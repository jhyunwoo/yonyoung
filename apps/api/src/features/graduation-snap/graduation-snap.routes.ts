import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { z } from "zod";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { AuditRepository } from "../audit/audit.model";
import { ok } from "../../shared/http/response";
import type {
  GraduationSnapRepository,
  GraduationSnapEntity,
  GraduationSnapUpdate,
} from "./graduation-snap.model";
import { scheduleRemovedUploadCleanup } from "../../shared/http/removed-upload-cleanup";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { can } from "../../shared/authorization/policy";
import type { Role } from "../../shared/authorization/types";
import {
  hasMeaningfulRichTextHtml,
  sanitizeRichTextHtml,
} from "../../shared/content/rich-text";
import {
  dataResponse,
  errorResponses,
  jsonBody,
} from "../../shared/openapi/responses";
import {
  GRADUATION_SNAP_AUDIT_RESOURCE_ID,
  recordAuditLog,
} from "../audit/audit.service";
import {
  ApiGraduationSnapSchema,
  ApiUpdateGraduationSnapSchema,
} from "./graduation-snap.contract";
import { GRADUATION_SNAP_LIMITS } from "@yonyoung/contracts/graduation-snap";
import { AppError } from "../../shared/errors/AppError";
import { ERROR_CODES } from "../../shared/errors/errorCodes";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type GraduationSnapRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => GraduationSnapRepository & AuditRepository;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

type GraduationSnapImageInput = {
  imageUrl: string;
  width?: number | null;
  height?: number | null;
};

// 사이트 설정·모집 계획과 같은 회장단 전용 리소스다.
const isPrivilegedActor = (role: Role): boolean =>
  can(role, "site_setting", "update");

/** 안내 카드 본문은 전시·활동 설명과 같은 sanitizer를 거쳐 응답한다. */
const sanitizeGraduationSnapNotices = <
  T extends { notices: { title: string; bodyHtml: string }[] },
>(
  content: T,
): T => ({
  ...content,
  notices: content.notices.map((notice) => ({
    ...notice,
    bodyHtml: sanitizeRichTextHtml(notice.bodyHtml),
  })),
});

/** 졸업스냅 내용이 담고 있는 업로드 주소(포스터·대표 사진·포트폴리오·안내 본문). */
const readGraduationSnapUploadValues = (
  content: GraduationSnapEntity,
): unknown[] => [
  content.posterImage?.imageUrl,
  content.featureImage?.imageUrl,
  content.portfolioImages.map((image) => image.imageUrl),
  content.notices.map((notice) => notice.bodyHtml),
];

const toStoredImage = (image: GraduationSnapImageInput) => ({
  imageUrl: image.imageUrl,
  width: image.width ?? null,
  height: image.height ?? null,
});

/**
 * 검증한 입력을 저장 형식으로 바꾼다. 안내 본문은 sanitize 후에도 내용이 남아 있어야 하고,
 * 빈 패키지 강조 문구는 null(표시 안 함)로 저장한다.
 */
const toGraduationSnapUpdate = (
  body: Omit<z.output<typeof ApiUpdateGraduationSnapSchema>, "expectedVersion">,
): GraduationSnapUpdate => {
  const {
    posterImage,
    featureImage,
    packages,
    notices,
    portfolioImages,
    ...rest
  } = body;
  const update: GraduationSnapUpdate = { ...rest };

  if (posterImage !== undefined) {
    update.posterImage = posterImage ? toStoredImage(posterImage) : null;
  }
  if (featureImage !== undefined) {
    update.featureImage = featureImage ? toStoredImage(featureImage) : null;
  }
  if (packages !== undefined) {
    update.packages = packages.map((item) => ({
      ...item,
      badge: item.badge ? item.badge : null,
    }));
  }
  if (notices !== undefined) {
    update.notices = notices.map((notice) => {
      const bodyHtml = sanitizeRichTextHtml(notice.bodyHtml);
      if (!hasMeaningfulRichTextHtml(bodyHtml)) {
        throw AppError.badRequest("안내 카드 본문은 비워둘 수 없습니다.");
      }
      // 길이는 저장할 값(sanitize 결과)으로 잰다. 보낸 값으로 재면 sanitize가 늘린 본문이 저장된 뒤
      // 그대로 다시 보낼 때 한도에 걸린다.
      if (bodyHtml.length > GRADUATION_SNAP_LIMITS.noticeBodyHtmlMaxLength) {
        throw AppError.badRequest(
          `안내 카드 본문은 ${GRADUATION_SNAP_LIMITS.noticeBodyHtmlMaxLength}자 이하여야 합니다.`,
        );
      }
      return { title: notice.title, bodyHtml };
    });
  }
  if (portfolioImages !== undefined) {
    update.portfolioImages = portfolioImages.map(toStoredImage);
  }

  return update;
};

const getGraduationSnapRoute = createRoute({
  method: "get",
  path: "/api/graduation-snap",
  tags: ["GraduationSnap"],
  operationId: "getGraduationSnap",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(
      ApiGraduationSnapSchema,
      "졸업스냅 페이지 내용 조회 성공",
    ),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const updateGraduationSnapRoute = createRoute({
  method: "patch",
  path: "/api/graduation-snap",
  tags: ["GraduationSnap"],
  operationId: "updateGraduationSnap",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiUpdateGraduationSnapSchema,
      "졸업스냅 페이지 내용 수정 요청",
    ),
  },
  responses: {
    200: dataResponse(
      ApiGraduationSnapSchema,
      "졸업스냅 페이지 내용 수정 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    409: errorResponses[409],
  },
});

export const registerGraduationSnapRoutes = (
  app: App,
  dependencies: GraduationSnapRouteDependencies,
) => {
  app.openapi(getGraduationSnapRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const data = await dependencies.getDataService(c).getGraduationSnap();
    return ok(c, sanitizeGraduationSnapNotices(data));
  });

  app.openapi(updateGraduationSnapRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isPrivilegedActor(actor.role)) {
      throw AppError.forbidden();
    }

    const { expectedVersion, ...fields } = readValidated(
      c,
      "json",
      ApiUpdateGraduationSnapSchema,
    );

    if (Object.keys(fields).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    const update = toGraduationSnapUpdate(fields);

    const dataService = dependencies.getDataService(c);
    const result = await dataService.updateGraduationSnap(
      update,
      expectedVersion,
    );
    // 편집을 시작한 뒤 다른 관리자가 저장했다. 저장하지 않았으므로 파일 정리·감사 로그도 없다.
    if (result.status === "conflict") {
      throw new AppError({
        httpStatus: 409,
        code: ERROR_CODES.VERSION_CONFLICT,
        message:
          "다른 관리자가 먼저 저장했습니다. 새로고침한 뒤 다시 저장해 주세요.",
      });
    }

    const { content, previous, changedFields } = result;
    // 지워진 파일은 저장과 같은 트랜잭션에서 읽은 직전 값과 비교해 찾는다.
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readGraduationSnapUploadValues(previous),
      readGraduationSnapUploadValues(content),
    );
    // 웹 폼은 저장할 때 모든 항목을 보낸다. 실제로 값이 바뀐 항목만 기록한다.
    if (changedFields.length > 0) {
      await recordAuditLog({
        dataService,
        actor,
        resourceType: "graduation_snap",
        resourceId: GRADUATION_SNAP_AUDIT_RESOURCE_ID,
        action: "update",
        changedFields: [...changedFields].sort(),
      });
    }
    return ok(c, sanitizeGraduationSnapNotices(content));
  });
};
