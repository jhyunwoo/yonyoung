import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { ApiActivitySchema } from "../activities/activity.contract";
import { ApiExhibitionSchema } from "../exhibitions/exhibition.contract";
import { ApiGenerationSchema } from "../generations/generation.contract";
import { ApiGraduationSnapSchema } from "../graduation-snap/graduation-snap.contract";
import { ApiLinktreeSchema } from "../linktree/linktree.contract";
import {
  ApiRecordViewBodySchema,
  ApiViewCountsQuerySchema,
  ApiViewCountsResponseSchema,
} from "../page-views/page-view.contract";
import { ApiRecruitingPlanSchema } from "../recruiting-plan/recruiting-plan.contract";
import { ApiSiteSettingsSchema } from "../site-settings/site-settings.contract";
import { ApiPublicGenerationWithMembersSchema } from "../users/user.contract";
import { ApiIdParamSchema } from "../../shared/openapi/common.contract";
import {
  dataResponse,
  errorResponses,
  noContentResponse,
  jsonBody,
} from "../../shared/openapi/responses";
import {
  badRequest,
  internalError,
  noContent,
  ok,
} from "../../shared/http/response";
import { respondWithPublicCache } from "../../shared/http/public-cache";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { ActivityRepository } from "../activities/activity.model";
import type { ExhibitionRepository } from "../exhibitions/exhibition.model";
import type { GenerationRepository } from "../generations/generation.model";
import type { GraduationSnapRepository } from "../graduation-snap/graduation-snap.model";
import type { LinktreeRepository } from "../linktree/linktree.model";
import {
  normalizePageViewResourceId,
  type PageViewRepository,
  type ViewCountStore,
} from "../page-views/page-view.model";
import type { RecruitingPlanRepository } from "../recruiting-plan/recruiting-plan.model";
import type { SiteSettingsRepository } from "../site-settings/site-settings.model";
import type { UserRepository } from "../users/user.model";
import {
  createR2Client,
  resolveR2Bucket,
} from "../../platform/storage/r2-client";
import { parseManagedObjectKey } from "../../shared/storage/object-keys";
import {
  resolvePublicObjectSigningSecrets,
  verifySignedPublicObjectSignature,
} from "../../shared/storage/public-object-signature";
import { AppError } from "../../shared/errors/AppError";
import { resolveTrustedClientIp } from "../../shared/http/client-ip";
import { readValidated } from "../../shared/http/validated-input";
import {
  buildAttachmentDownloadName,
  buildPhotographerDirectory,
  parseViewCountQuery,
  resolvePublicMediaContentType,
  sanitizePublicActivity,
  sanitizePublicExhibition,
  sanitizePublicGraduationSnap,
  sanitizePublicLinktree,
  sanitizePublicRecruitingPlan,
  sanitizePublicSiteSettings,
  withoutEditorInfo,
  zeroFillViewCounts,
} from "./public.policy";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type PublicRouteDependencies = {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => Pick<ActivityRepository, "listPublicActivities" | "getActivityById"> &
    Pick<ExhibitionRepository, "listPublicExhibitions" | "getExhibitionById"> &
    Pick<GenerationRepository, "listGenerations"> &
    Pick<GraduationSnapRepository, "getGraduationSnap"> &
    Pick<LinktreeRepository, "listLinktrees"> &
    Pick<PageViewRepository, "isActiveViewResource" | "recordPageView"> &
    Pick<RecruitingPlanRepository, "getCurrentRecruitingPlan"> &
    Pick<SiteSettingsRepository, "getSiteSettings"> &
    Pick<UserRepository, "listUsers">;
  getViewCountStore: (c: Context<HonoAppEnv>) => ViewCountStore;
  allowPageViewWrite: (c: Context<HonoAppEnv>) => Promise<boolean>;
};

const PUBLIC_MEDIA_CACHE_CONTROL =
  "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";
const VIEW_COUNTS_CACHE_CONTROL = "no-store, no-cache, must-revalidate";
const listPublicActivitiesRoute = createRoute({
  method: "get",
  path: "/api/public/activities",
  tags: ["Public"],
  operationId: "listPublicActivities",
  responses: {
    200: dataResponse(ApiActivitySchema.array(), "공개 활동 목록 조회 성공"),
  },
});

const listPublicExhibitionsRoute = createRoute({
  method: "get",
  path: "/api/public/exhibitions",
  tags: ["Public"],
  operationId: "listPublicExhibitions",
  responses: {
    200: dataResponse(ApiExhibitionSchema.array(), "공개 전시 목록 조회 성공"),
  },
});

const getPublicActivityByIdRoute = createRoute({
  method: "get",
  path: "/api/public/activities/{id}",
  tags: ["Public"],
  operationId: "getPublicActivityById",
  request: {
    params: ApiIdParamSchema,
  },
  responses: {
    200: dataResponse(ApiActivitySchema, "공개 활동 상세 조회 성공"),
    400: errorResponses[400],
    404: errorResponses[404],
  },
});

const getPublicExhibitionByIdRoute = createRoute({
  method: "get",
  path: "/api/public/exhibitions/{id}",
  tags: ["Public"],
  operationId: "getPublicExhibitionById",
  request: {
    params: ApiIdParamSchema,
  },
  responses: {
    200: dataResponse(ApiExhibitionSchema, "공개 전시 상세 조회 성공"),
    400: errorResponses[400],
    404: errorResponses[404],
  },
});

const listPublicLinktreeRoute = createRoute({
  method: "get",
  path: "/api/public/linktree",
  tags: ["Public"],
  operationId: "listPublicLinktree",
  responses: {
    200: dataResponse(
      ApiLinktreeSchema.array(),
      "공개 링크트리 목록 조회 성공",
    ),
  },
});

const getPublicSiteSettingsRoute = createRoute({
  method: "get",
  path: "/api/public/site-settings",
  tags: ["Public"],
  operationId: "getPublicSiteSettings",
  responses: {
    200: dataResponse(ApiSiteSettingsSchema, "공개 사이트 기본 설정 조회 성공"),
  },
});

const getPublicCurrentRecruitingPlanRoute = createRoute({
  method: "get",
  path: "/api/public/recruiting-plan/current",
  tags: ["Public"],
  operationId: "getPublicCurrentRecruitingPlan",
  responses: {
    200: dataResponse(
      ApiRecruitingPlanSchema.nullable(),
      "공개 현재 연도 모집 계획 조회 성공",
    ),
  },
});

const getPublicGraduationSnapRoute = createRoute({
  method: "get",
  path: "/api/public/graduation-snap",
  tags: ["Public"],
  operationId: "getPublicGraduationSnap",
  responses: {
    200: dataResponse(
      ApiGraduationSnapSchema,
      "공개 졸업스냅 페이지 내용 조회 성공",
    ),
  },
});

const listPublicGenerationsRoute = createRoute({
  method: "get",
  path: "/api/public/generations",
  tags: ["Public"],
  operationId: "listPublicGenerations",
  responses: {
    200: dataResponse(ApiGenerationSchema.array(), "공개 기수 목록 조회 성공"),
  },
});

const listPublicPhotographersRoute = createRoute({
  method: "get",
  path: "/api/public/photographers",
  tags: ["Public"],
  operationId: "listPublicPhotographers",
  responses: {
    200: dataResponse(
      ApiPublicGenerationWithMembersSchema.array(),
      "공개 기수별 사진가 목록 조회 성공",
    ),
  },
});

const recordViewRoute = createRoute({
  method: "post",
  path: "/api/public/views",
  tags: ["Public"],
  operationId: "recordView",
  request: {
    body: jsonBody(ApiRecordViewBodySchema, "조회수 기록 요청 본문"),
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
  },
});

const getViewCountsRoute = createRoute({
  method: "get",
  path: "/api/public/views",
  tags: ["Public"],
  operationId: "getViewCounts",
  request: {
    query: ApiViewCountsQuerySchema,
  },
  responses: {
    200: dataResponse(ApiViewCountsResponseSchema, "조회수 일괄 조회 성공"),
    400: errorResponses[400],
    429: errorResponses[429],
  },
});

export const registerPublicRoutes = (
  app: App,
  dependencies: PublicRouteDependencies,
) => {
  app.get("/api/public/media/:objectKey{.+}", async (c) => {
    const objectKey = c.req.param("objectKey");
    if (typeof objectKey !== "string" || objectKey.length === 0) {
      throw AppError.notFound();
    }

    const parsedObjectKey = parseManagedObjectKey(objectKey);
    if (!parsedObjectKey) {
      throw AppError.notFound();
    }

    const signingSecrets = resolvePublicObjectSigningSecrets(c.env);
    if (signingSecrets.length === 0) {
      return internalError(
        c,
        "스토리지 공개 URL 검증용 서명 설정이 누락되었습니다.",
      );
    }

    const signature = c.req.query("sig");
    const isValidSignature = await verifySignedPublicObjectSignature({
      objectKey,
      signature,
      signingSecrets,
    });
    if (!isValidSignature) {
      throw AppError.notFound();
    }

    // 서명은 객체 키만 덮는다. 쿼리를 덧붙이거나 경로를 다르게 인코딩한 주소는 매번 새 캐시 항목이
    // 되어 요청마다 R2를 읽으므로, 발급한 형태의 주소로 돌려보낸다.
    const requestUrl = new URL(c.req.url);
    const canonicalUrl = `/api/public/media/${objectKey}?sig=${signature?.trim()}`;
    if (`${requestUrl.pathname}${requestUrl.search}` !== canonicalUrl) {
      c.header("Cache-Control", "no-store");
      return c.redirect(canonicalUrl, 302);
    }

    const bucket = resolveR2Bucket(c.env);
    const object = await createR2Client(bucket).getObject(objectKey);
    if (!object) {
      throw AppError.notFound();
    }

    const resolvedContentType = resolvePublicMediaContentType(
      objectKey,
      object.httpMetadata?.contentType,
    );
    if (!resolvedContentType) {
      throw AppError.notFound();
    }

    const headers = new Headers();
    headers.set("Cache-Control", PUBLIC_MEDIA_CACHE_CONTROL);
    headers.set("Content-Type", resolvedContentType.contentType);
    headers.set("X-Content-Type-Options", "nosniff");

    if (resolvedContentType.isAttachment) {
      const downloadName = buildAttachmentDownloadName(
        parsedObjectKey.fileToken,
      );
      headers.set(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
      );
    }

    if (object.httpEtag) {
      headers.set("ETag", object.httpEtag);
    }

    if (typeof object.size === "number" && Number.isFinite(object.size)) {
      headers.set("Content-Length", String(object.size));
    }

    return new Response(object.body, {
      status: 200,
      headers,
    });
  });

  app.openapi(listPublicActivitiesRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies.getDataService(c).listPublicActivities();
      const sanitized = data
        .map(sanitizePublicActivity)
        .filter((activity): activity is NonNullable<typeof activity> =>
          Boolean(activity),
        );
      return ok(c, sanitized);
    }),
  );

  app.openapi(getPublicActivityByIdRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const params = readValidated(c, "param", ApiIdParamSchema);

      const data = await dependencies
        .getDataService(c)
        .getActivityById(params.id);
      if (!data) {
        throw AppError.notFound();
      }
      const sanitized = sanitizePublicActivity(data);
      if (!sanitized) {
        throw AppError.notFound();
      }
      return ok(c, sanitized);
    }),
  );

  app.openapi(listPublicExhibitionsRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies.getDataService(c).listPublicExhibitions();
      const sanitized = data
        .map(sanitizePublicExhibition)
        .filter((exhibition): exhibition is NonNullable<typeof exhibition> =>
          Boolean(exhibition),
        );
      return ok(c, sanitized);
    }),
  );

  app.openapi(getPublicExhibitionByIdRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const params = readValidated(c, "param", ApiIdParamSchema);

      const data = await dependencies
        .getDataService(c)
        .getExhibitionById(params.id);
      if (!data) {
        throw AppError.notFound();
      }
      const sanitized = sanitizePublicExhibition(data);
      if (!sanitized) {
        throw AppError.notFound();
      }
      return ok(c, sanitized);
    }),
  );

  app.openapi(listPublicLinktreeRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies.getDataService(c).listLinktrees();
      return ok(c, data.map(sanitizePublicLinktree));
    }),
  );

  app.openapi(getPublicSiteSettingsRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies.getDataService(c).getSiteSettings();
      return ok(c, sanitizePublicSiteSettings(data));
    }),
  );

  app.openapi(getPublicCurrentRecruitingPlanRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies
        .getDataService(c)
        .getCurrentRecruitingPlan();
      return ok(c, data ? sanitizePublicRecruitingPlan(data) : null);
    }),
  );

  app.openapi(getPublicGraduationSnapRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies.getDataService(c).getGraduationSnap();
      return ok(c, sanitizePublicGraduationSnap(data));
    }),
  );

  app.openapi(listPublicGenerationsRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const data = await dependencies
        .getDataService(c)
        .listGenerations()
        .then((rows) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder));
      return ok(c, data.map(withoutEditorInfo));
    }),
  );

  app.openapi(listPublicPhotographersRoute, async (c) =>
    respondWithPublicCache(c, async () => {
      const dataService = dependencies.getDataService(c);
      const [generations, users] = await Promise.all([
        dataService.listGenerations(),
        dataService.listUsers(),
      ]);

      return ok(c, buildPhotographerDirectory(generations, users));
    }),
  );

  app.openapi(recordViewRoute, async (c) => {
    const parsed = ApiRecordViewBodySchema.safeParse(await c.req.json());
    if (!parsed.success) {
      return badRequest(
        c,
        parsed.error.issues[0]?.message ?? "잘못된 요청입니다.",
      );
    }

    const { resourceType } = parsed.data;
    const resourceId = normalizePageViewResourceId(
      resourceType,
      parsed.data.resourceId,
    );

    if (!(await dependencies.allowPageViewWrite(c))) {
      return noContent(c);
    }

    const store = dependencies.getViewCountStore(c);
    const dataService = dependencies.getDataService(c);

    let isActiveTarget = false;
    try {
      isActiveTarget = await dataService.isActiveViewResource(
        resourceType,
        resourceId,
      );
    } catch {
      // Fail closed on validation lookup errors without changing the 204 contract.
    }
    if (!isActiveTarget) {
      return noContent(c);
    }

    // 1. aggregated count 업데이트 (public display용)
    await store.recordView(resourceType, resourceId);

    // 2. detailed log 기록 (admin stats용)
    try {
      await dataService.recordPageView(resourceType, resourceId);
    } catch {
      // fire-and-forget: log 기록 실패는 무시
    }

    return noContent(c);
  });

  app.openapi(getViewCountsRoute, async (c) => {
    const { resourceType, resourceIds: rawIds } = readValidated(
      c,
      "query",
      ApiViewCountsQuerySchema,
    );
    const { resourceIds, normalizedResourceIds } = parseViewCountQuery(
      resourceType,
      rawIds,
    );

    // 이 읽기는 캐시가 없어 요청마다 D1을 읽는다. 한도 확인 실패와 바인딩이 없는 환경은 통과시킨다.
    const admission = await c.env?.VIEW_COUNTS_RATE_LIMITER?.limit({
      key: `view-counts:${resolveTrustedClientIp(c)}`,
    }).catch(() => undefined);
    if (admission?.success === false) {
      throw AppError.tooManyRequests(
        "조회수 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
      );
    }

    const store = dependencies.getViewCountStore(c);
    const counts = await store.getViewCounts(
      resourceType,
      normalizedResourceIds,
    );
    const result = zeroFillViewCounts(resourceType, resourceIds, counts);

    const response = ok(c, result);
    response.headers.set("Cache-Control", VIEW_COUNTS_CACHE_CONTROL);
    return response;
  });
};
