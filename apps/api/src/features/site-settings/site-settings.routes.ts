import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { SiteSettingsRepository } from "./site-settings.model";
import type { AuditRepository } from "../audit/audit.model";
import type { ActivityRepository } from "../activities/activity.model";
import type { ExhibitionRepository } from "../exhibitions/exhibition.model";
import { ok } from "../../shared/http/response";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { can } from "../../shared/authorization/policy";
import type { Role } from "../../shared/authorization/types";
import {
  dataResponse,
  errorResponses,
  jsonBody,
} from "../../shared/openapi/responses";
import {
  ApiSiteSettingsSchema,
  ApiUpdateSiteSettingsSchema,
} from "./site-settings.contract";
import { AppError } from "../../shared/errors/AppError";
import type { ApiHomeHeroItem } from "@yonyoung/contracts/site-settings";
import {
  SITE_SETTINGS_AUDIT_RESOURCE_ID,
  recordAuditLog,
} from "../audit/audit.service";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type SiteSettingsRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => SiteSettingsRepository &
    AuditRepository &
    Pick<ActivityRepository, "getActivityById"> &
    Pick<ExhibitionRepository, "getExhibitionById">;
};

const isPrivilegedActor = (role: Role): boolean =>
  can(role, "site_setting", "update");

const normalizeInstagramId = (value: string): string => {
  return value.trim().replace(/^@+/, "");
};

/** 고른 전시·활동이 지금 있는지 저장 전에 확인한다(지워진 뒤에는 웹이 남은 것이나 최근 전시로 대신한다). */
const assertHomeHeroTargetExists = async (
  dataService: ReturnType<SiteSettingsRouteDependencies["getDataService"]>,
  input: {
    homeHeroType?: string;
    homeHeroTargetId?: string | null;
    homeHeroExhibitionIds?: string[];
    homeHeroItems?: ApiHomeHeroItem[];
  },
) => {
  const {
    homeHeroType,
    homeHeroTargetId,
    homeHeroExhibitionIds,
    homeHeroItems,
  } = input;
  // 직접 고르기 목록의 전시·활동도 전시 목록·활동 하나와 같은 규칙으로 확인한다. 졸업스냅은 늘 있다.
  const customItems = homeHeroType === "custom" ? (homeHeroItems ?? []) : [];
  const exhibitionIds = [
    ...(homeHeroType === "exhibition" ? (homeHeroExhibitionIds ?? []) : []),
    ...customItems.flatMap((item) =>
      item.type === "exhibition" ? [item.id] : [],
    ),
  ];
  const activityIds = [
    ...(homeHeroType === "activity" && homeHeroTargetId
      ? [homeHeroTargetId]
      : []),
    ...customItems.flatMap((item) =>
      item.type === "activity" ? [item.id] : [],
    ),
  ];
  const [exhibitions, activities] = await Promise.all([
    Promise.all(exhibitionIds.map((id) => dataService.getExhibitionById(id))),
    Promise.all(activityIds.map((id) => dataService.getActivityById(id))),
  ]);
  if (exhibitions.some((exhibition) => !exhibition)) {
    throw AppError.badRequest("홈 히어로로 고른 전시를 찾을 수 없습니다.");
  }
  if (activities.some((activity) => !activity)) {
    throw AppError.badRequest("홈 히어로로 고른 활동을 찾을 수 없습니다.");
  }
};

const getSiteSettingsRoute = createRoute({
  method: "get",
  path: "/api/site-settings",
  tags: ["SiteSettings"],
  operationId: "getSiteSettings",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(ApiSiteSettingsSchema, "웹사이트 기본 설정 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const updateSiteSettingsRoute = createRoute({
  method: "patch",
  path: "/api/site-settings",
  tags: ["SiteSettings"],
  operationId: "updateSiteSettings",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiUpdateSiteSettingsSchema, "웹사이트 기본 설정 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiSiteSettingsSchema, "웹사이트 기본 설정 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

export const registerSiteSettingsRoutes = (
  app: App,
  dependencies: SiteSettingsRouteDependencies,
) => {
  app.openapi(getSiteSettingsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const data = await dependencies.getDataService(c).getSiteSettings();
    return ok(c, data);
  });

  app.openapi(updateSiteSettingsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const body = readValidated(c, "json", ApiUpdateSiteSettingsSchema);

    if (Object.keys(body).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    const normalized = {
      ...body,
      ...(body.footerInstagramId !== undefined
        ? { footerInstagramId: normalizeInstagramId(body.footerInstagramId) }
        : {}),
      // 종류를 바꾸면 전시 목록·직접 고르기 목록도 함께 정한다. 그 목록을 쓰지 않는 종류는 목록을
      // 비운다(보내지 않아도 된다).
      ...(body.homeHeroType !== undefined
        ? {
            homeHeroExhibitionIds:
              body.homeHeroType === "exhibition"
                ? (body.homeHeroExhibitionIds ?? [])
                : [],
            homeHeroItems:
              body.homeHeroType === "custom" ? (body.homeHeroItems ?? []) : [],
          }
        : {}),
    };

    const dataService = dependencies.getDataService(c);
    await assertHomeHeroTargetExists(dataService, normalized);
    // 웹 폼은 저장할 때 모든 항목을 보낸다. 요청 키가 아니라, 저장과 같은 트랜잭션에서
    // 실제로 값이 바뀐 항목만 기록한다(동시 저장 시에도 커밋된 전이와 일치).
    const { settings: data, changedFields } =
      await dataService.updateSiteSettings(normalized);
    // 후원 계좌·연락처는 공개 페이지에 그대로 노출되므로 누가 언제 바꿨는지 남긴다.
    if (changedFields.length > 0) {
      await recordAuditLog({
        dataService,
        actor,
        resourceType: "site_settings",
        resourceId: SITE_SETTINGS_AUDIT_RESOURCE_ID,
        action: "update",
        changedFields: [...changedFields].sort(),
      });
    }
    return ok(c, data);
  });
};
