import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  ApiDashboardPageViewStatsSchema,
  ApiPageViewAnalyticsQuerySchema,
  ApiPageViewAnalyticsSchema,
  ApiPageViewStatsSchema,
  ApiRecordEngagementRequestSchema,
  ApiRecordPageViewRequestSchema,
  ApiVisitorInsightsQuerySchema,
  ApiVisitorInsightsSchema,
} from "./page-view.contract";
import { resolveAnalyticsRange } from "./page-view-analytics";
import {
  dataResponse,
  errorResponses,
  jsonBody,
} from "../../shared/openapi/responses";
import { z } from "../../shared/openapi/zod";
import { ok } from "../../shared/http/response";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import {
  normalizePageViewResourceId,
  type PageViewRepository,
  type ViewCountStore,
  type VisitorEventRepository,
} from "./page-view.model";
import { classifyDevice, normalizeReferrerHost } from "./page-view-target";
import {
  DAILY_DETAILED_PAGE_VIEW_LIMIT,
  canReadPageViewStats,
  hasAnalyticsEventIds,
  isBotUserAgent,
} from "./page-view.policy";
import { readValidated } from "../../shared/http/validated-input";
import { AppError } from "../../shared/errors/AppError";
import { logger } from "../../shared/logging/logger";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type PageViewRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => PageViewRepository & VisitorEventRepository;
  getViewCountStore: (c: Context<HonoAppEnv>) => ViewCountStore;
  allowPageViewWrite: (c: Context<HonoAppEnv>) => Promise<boolean>;
};

const RecordPageViewResponseSchema = z
  .object({ ok: z.literal(true) })
  .openapi("ApiRecordPageViewResponse");

const recordPageViewRoute = createRoute({
  method: "post",
  path: "/api/public/page-views",
  tags: ["Public"],
  operationId: "recordPageView",
  request: {
    body: jsonBody(ApiRecordPageViewRequestSchema, "방문 기록 요청 본문"),
  },
  responses: {
    200: {
      description: "방문 기록 처리 결과 (실패해도 200으로 응답)",
      content: {
        "application/json": {
          schema: RecordPageViewResponseSchema,
        },
      },
    },
    400: errorResponses[400],
  },
});

const recordEngagementRoute = createRoute({
  method: "post",
  path: "/api/public/page-views/engagement",
  tags: ["Public"],
  operationId: "recordPageViewEngagement",
  request: {
    body: jsonBody(
      ApiRecordEngagementRequestSchema,
      "체류 시간 기록 요청 본문",
    ),
  },
  responses: {
    200: {
      description: "체류 시간 기록 처리 결과 (실패해도 200으로 응답)",
      content: {
        "application/json": {
          schema: RecordPageViewResponseSchema,
        },
      },
    },
    400: errorResponses[400],
  },
});

const getPageViewStatsRoute = createRoute({
  method: "get",
  path: "/api/admin/page-views/stats",
  tags: ["Dashboard"],
  operationId: "getPageViewStats",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(ApiPageViewStatsSchema, "방문 통계 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getDashboardPageViewStatsRoute = createRoute({
  method: "get",
  path: "/api/admin/page-views/dashboard",
  tags: ["Dashboard"],
  operationId: "getDashboardPageViewStats",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(
      ApiDashboardPageViewStatsSchema,
      "대시보드 방문 통계 조회 성공",
    ),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getPageViewAnalyticsRoute = createRoute({
  method: "get",
  path: "/api/admin/page-views/analytics",
  tags: ["Dashboard"],
  operationId: "getPageViewAnalytics",
  security: [{ cookieAuth: [] }],
  request: {
    query: ApiPageViewAnalyticsQuerySchema,
  },
  responses: {
    200: dataResponse(ApiPageViewAnalyticsSchema, "기간별 방문 분석 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getVisitorInsightsRoute = createRoute({
  method: "get",
  path: "/api/admin/page-views/insights",
  tags: ["Dashboard"],
  operationId: "getVisitorInsights",
  security: [{ cookieAuth: [] }],
  request: {
    query: ApiVisitorInsightsQuerySchema,
  },
  responses: {
    200: dataResponse(ApiVisitorInsightsSchema, "방문자 분석 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    429: errorResponses[429],
  },
});

// 조회수 기록은 fire-and-forget이다. 기록 단계의 실패는 무시하고 항상 200으로 응답한다.
export const registerPageViewRoutes = (
  app: App,
  dependencies: PageViewRouteDependencies,
) => {
  app.openapi(recordPageViewRoute, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw AppError.badRequest("잘못된 요청 본문입니다.");
    }

    const parsed = ApiRecordPageViewRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw AppError.badRequest(
        parsed.error.issues[0]?.message ?? "잘못된 요청입니다.",
      );
    }

    if (!(await dependencies.allowPageViewWrite(c))) {
      return c.json({ ok: true } as const, 200);
    }

    const dataService = dependencies.getDataService(c);
    const { pageType } = parsed.data;
    const resourceId = normalizePageViewResourceId(
      pageType,
      parsed.data.resourceId,
    );

    let isActiveTarget = false;
    try {
      isActiveTarget = await dataService.isActiveViewResource(
        pageType,
        resourceId,
      );
    } catch {
      // Validation lookup failure is fail-closed, while preserving the public API.
    }
    if (!isActiveTarget) {
      return c.json({ ok: true } as const, 200);
    }

    const visit = parsed.data;
    const userAgent = c.req.header("user-agent");
    const recordsEntry = visit.entry === true;
    const recordsEvent =
      hasAnalyticsEventIds(visit) && !isBotUserAgent(userAgent);

    // 방문 단위 기록(유입 경로·방문 이벤트)은 요청마다 행이 늘고 2년간 보관된다. 익명 요청이
    // D1을 끝없이 채우지 못하도록, 하루 상한을 넘으면 집계 카운터만 올리고 나머지는 멈춘다.
    let detailAllowed = false;
    if (recordsEntry || recordsEvent) {
      try {
        const reserved = await dataService.reserveDetailedPageView(
          DAILY_DETAILED_PAGE_VIEW_LIMIT,
        );
        detailAllowed = reserved !== null;
        if (reserved === DAILY_DETAILED_PAGE_VIEW_LIMIT) {
          // 마지막 한 건을 쓴 요청만 남기므로 하루에 한 번이다.
          logger.warn({
            event: "page_view.daily_detail_limit_reached",
            limit: DAILY_DETAILED_PAGE_VIEW_LIMIT,
          });
        }
      } catch {
        // 확인하지 못하면 방문 단위 기록을 남기지 않는다.
      }
    }

    try {
      await dataService.recordPageView(pageType, resourceId);
    } catch {
      // fire-and-forget: 기록 실패는 무시
    }

    if (detailAllowed && recordsEntry) {
      try {
        await dataService.recordPageViewEntry({
          referrerHost: normalizeReferrerHost(visit.referrerHost),
          device: classifyDevice(userAgent),
        });
      } catch {
        // fire-and-forget: 기록 실패는 무시
      }
    }

    // 2. aggregated count 업데이트 (public display용)
    // activity, exhibition, notice, home 타입에 대해 통합 관리
    try {
      const store = dependencies.getViewCountStore(c);
      await store.recordView(pageType, resourceId);
    } catch {
      // fire-and-forget: 기록 실패는 무시
    }

    if (detailAllowed && recordsEvent) {
      const { visitorId, sessionId, pageviewId } = visit;
      let isMember = false;
      try {
        // 누구나 가입해 승인 대기 계정을 만들 수 있으므로 승인된 계정만 회원으로 센다.
        const actor = await dependencies.resolveActor(c);
        isMember = actor !== null && actor.role !== "unverified";
      } catch {
        // 세션 조회가 실패해도 방문 기록은 남긴다.
      }
      try {
        await dataService.recordAnalyticsEvent({
          id: pageviewId,
          visitorId,
          sessionId,
          visitedAt: Date.now(),
          pageType,
          resourceId,
          referrerHost:
            visit.sessionStart === true
              ? normalizeReferrerHost(visit.sessionReferrerHost)
              : null,
          device: classifyDevice(userAgent),
          isMember,
        });
      } catch {
        // fire-and-forget: 기록 실패는 무시
      }
    }

    return c.json({ ok: true } as const, 200);
  });

  app.openapi(recordEngagementRoute, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw AppError.badRequest("잘못된 요청 본문입니다.");
    }

    const parsed = ApiRecordEngagementRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw AppError.badRequest(
        parsed.error.issues[0]?.message ?? "잘못된 요청입니다.",
      );
    }

    if (!(await dependencies.allowPageViewWrite(c))) {
      return c.json({ ok: true } as const, 200);
    }

    try {
      await dependencies
        .getDataService(c)
        .recordEngagement({ ...parsed.data, nowMs: Date.now() });
    } catch {
      // fire-and-forget: 기록 실패는 무시
    }
    return c.json({ ok: true } as const, 200);
  });

  app.openapi(getPageViewStatsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!canReadPageViewStats(actor.role)) {
      throw AppError.forbidden();
    }

    const stats = await dependencies.getDataService(c).getPageViewStats();
    return ok(c, stats);
  });

  app.openapi(getDashboardPageViewStatsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!canReadPageViewStats(actor.role)) {
      throw AppError.forbidden();
    }

    const stats = await dependencies
      .getDataService(c)
      .getDashboardPageViewStats();
    return ok(c, stats);
  });

  app.openapi(getPageViewAnalyticsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!canReadPageViewStats(actor.role)) {
      throw AppError.forbidden();
    }

    const query = readValidated(c, "query", ApiPageViewAnalyticsQuerySchema);
    const range = resolveAnalyticsRange(query, Date.now());
    const analytics = await dependencies
      .getDataService(c)
      .getPageViewAnalytics(range);
    return ok(c, analytics);
  });

  app.openapi(getVisitorInsightsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!canReadPageViewStats(actor.role)) {
      throw AppError.forbidden();
    }

    // 한 번에 이벤트를 많게는 20만 행 읽는다. 한도 확인 실패와 바인딩이 없는 환경은 통과시킨다.
    const admission = await c.env?.VISITOR_INSIGHTS_RATE_LIMITER?.limit({
      key: `visitor-insights:${actor.id}`,
    }).catch(() => undefined);
    if (admission?.success === false) {
      throw AppError.tooManyRequests(
        "방문자 분석 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
      );
    }

    const query = readValidated(c, "query", ApiVisitorInsightsQuerySchema);
    const range = resolveAnalyticsRange(query, Date.now());
    const insights = await dependencies
      .getDataService(c)
      .getVisitorInsights(range, {
        audience: query.audience ?? "all",
        device: query.device ?? "all",
        // 저장할 때와 같은 규칙으로 정규화해야 www. 같은 표기 차이로 결과가 비지 않는다.
        // "direct"는 호스트명 형식이 아니라 정규화하면 "other"가 되므로 그대로 넘긴다.
        referrer:
          query.referrer === undefined || query.referrer === "all"
            ? "all"
            : query.referrer === "direct"
              ? "direct"
              : normalizeReferrerHost(query.referrer),
        landing: query.landing ?? "all",
      });
    return ok(c, insights);
  });
};
