import type { OpenAPIHono } from "@hono/zod-openapi";
import packageJson from "../../../package.json";
import {
  runInfrastructureHealthChecks,
  toPublicHealthReport,
  type PublicHealthReport,
} from "./health-check";
import { isManagerLikeRole } from "../../shared/authorization/policy";
import type { AppDependencies } from "../dependencies";
import { AppError } from "../../shared/errors/AppError";
import { requireAuthenticatedActor } from "../../shared/http/route-guards";
import type { HonoAppEnv } from "../../shared/env/bindings";
import { healthRoute, readinessRoute, statusRoute } from "./system.contract";

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type SystemRouteDependencies = Pick<AppDependencies, "resolveActor">;

const API_NAME = "yonyoung-api" as const;
const PUBLIC_HEALTH_CACHE_MS = 10_000;
const READINESS_FETCH_SITES = new Set(["same-origin", "none"]);
const API_VERSION =
  typeof packageJson.version === "string" &&
  packageJson.version.trim().length > 0
    ? packageJson.version
    : "0.0.0";

export const registerSystemRoutes = (
  app: OpenAPIHono<HonoAppEnv>,
  dependencies: SystemRouteDependencies,
) => {
  app.openapi(statusRoute, (c) =>
    c.json({
      status: "ok" as const,
      api: API_NAME,
      version: API_VERSION,
      serverTime: new Date().toISOString(),
    }),
  );

  // 공개 엔드포인트라 요청마다 D1/R2를 두드리지 않도록 isolate 단위로 잠깐 재사용한다.
  let publicHealthCache: {
    expiresAt: number;
    report: PublicHealthReport;
  } | null = null;

  app.openapi(healthRoute, async (c) => {
    c.header("Cache-Control", "no-store, no-cache, must-revalidate");

    const now = Date.now();
    if (!publicHealthCache || publicHealthCache.expiresAt <= now) {
      // 점검이 끝나기 전에 온 요청은 직전 결과를 받는다. 함께 만료를 본 요청마다 점검하지 않는다.
      if (publicHealthCache) {
        publicHealthCache.expiresAt = now + PUBLIC_HEALTH_CACHE_MS;
      }
      const report = await runInfrastructureHealthChecks(c.env, {
        depth: "shallow",
      });
      publicHealthCache = {
        expiresAt: now + PUBLIC_HEALTH_CACHE_MS,
        report: toPublicHealthReport(report),
      };
    }

    const publicReport = publicHealthCache.report;
    return publicReport.status === "healthy"
      ? c.json(publicReport, 200)
      : c.json(publicReport, 503);
  });

  app.openapi(readinessRoute, async (c) => {
    c.header("Cache-Control", "no-store, no-cache, must-revalidate");
    // GET이라 CSRF 검사를 거치지 않지만 D1·R2에 시험용 값을 쓴다. 다른 사이트의 링크로는 돌리지 않는다.
    // ac.kr 은 공개 접미사라 학교의 다른 호스트가 모두 same-site 이므로 same-site 도 거절한다.
    const secFetchSite = c.req.header("sec-fetch-site")?.trim().toLowerCase();
    if (secFetchSite && !READINESS_FETCH_SITES.has(secFetchSite)) {
      throw AppError.forbidden();
    }
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!isManagerLikeRole(actor.role)) {
      throw AppError.forbidden();
    }

    const healthReport = await runInfrastructureHealthChecks(c.env, {
      depth: "deep",
    });
    return healthReport.status === "healthy"
      ? c.json(healthReport, 200)
      : c.json(healthReport, 503);
  });
};
