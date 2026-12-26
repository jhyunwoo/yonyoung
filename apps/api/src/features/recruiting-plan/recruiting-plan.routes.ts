import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { RecruitingPlanRepository } from "./recruiting-plan.model";
import type { AuditRepository } from "../audit/audit.model";
import { readChangedFields, recordAuditLog } from "../audit/audit.service";
import { ok } from "../../shared/http/response";
import { scheduleRemovedUploadCleanup } from "../../shared/http/schedule-upload-cleanup";
import { readBeforeUploadCleanup } from "../../shared/storage/upload-cleanup";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { requireMeaningfulRichText } from "../../shared/content/rich-text";
import {
  dataResponse,
  errorResponses,
  jsonBody,
} from "../../shared/openapi/responses";
import {
  ApiRecruitingPlanSchema,
  ApiUpsertCurrentRecruitingPlanSchema,
} from "./recruiting-plan.contract";
import {
  assertRecruitmentPeriod,
  isPrivilegedActor,
  sanitizeRecruitingPlanContentField,
} from "./recruiting-plan.policy";
import { AppError } from "../../shared/errors/AppError";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type RecruitingPlanRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => RecruitingPlanRepository & Pick<AuditRepository, "createAuditLog">;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

const getCurrentRecruitingPlanRoute = createRoute({
  method: "get",
  path: "/api/recruiting-plan/current",
  tags: ["RecruitingPlan"],
  operationId: "getCurrentRecruitingPlan",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(
      ApiRecruitingPlanSchema.nullable(),
      "현재 연도 모집 계획 조회 성공",
    ),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const upsertCurrentRecruitingPlanRoute = createRoute({
  method: "patch",
  path: "/api/recruiting-plan/current",
  tags: ["RecruitingPlan"],
  operationId: "upsertCurrentRecruitingPlan",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiUpsertCurrentRecruitingPlanSchema,
      "현재 연도 모집 계획 수정 요청",
    ),
  },
  responses: {
    200: dataResponse(ApiRecruitingPlanSchema, "현재 연도 모집 계획 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

export const registerRecruitingPlanRoutes = (
  app: App,
  dependencies: RecruitingPlanRouteDependencies,
) => {
  app.openapi(getCurrentRecruitingPlanRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const data = await dependencies
      .getDataService(c)
      .getCurrentRecruitingPlan();
    return ok(c, data ? sanitizeRecruitingPlanContentField(data) : null);
  });

  app.openapi(upsertCurrentRecruitingPlanRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const body = readValidated(c, "json", ApiUpsertCurrentRecruitingPlanSchema);

    const sanitizedContent = requireMeaningfulRichText(
      body.content,
      "세부 내용은 비워둘 수 없습니다.",
    );

    assertRecruitmentPeriod(body.recruitmentStartAt, body.recruitmentEndAt);

    const dataService = dependencies.getDataService(c);
    const before = await readBeforeUploadCleanup(() =>
      dataService.getCurrentRecruitingPlan(),
    );
    const data = await dataService.upsertCurrentRecruitingPlan({
      title: body.title.trim(),
      content: sanitizedContent,
      promotionImageUrls: body.promotionImageUrls,
      recruitmentStartAt: new Date(body.recruitmentStartAt),
      recruitmentEndAt: new Date(body.recruitmentEndAt),
    });
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      before ? [before.content, before.promotionImageUrls] : [],
      [data.content, data.promotionImageUrls],
    );
    await recordAuditLog({
      dataService,
      actor,
      resourceType: "recruiting_plan",
      resourceId: String(data.year),
      action: "update",
      changedFields: readChangedFields(body, ["updatedAt"]),
    });
    return ok(c, sanitizeRecruitingPlanContentField(data));
  });
};
