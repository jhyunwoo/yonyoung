import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

// 운영 API Worker. 웹 서버가 부르는 API 요청은 이 서비스 바인딩으로 같은 Cloudflare 안에서 바로 간다
// (server/http/api-fetch.ts). 로컬 dev·e2e(mode가 production이 아님)에는 바인딩을 두지 않고
// API_BASE_URL(로컬 wrangler dev 또는 모의 API)로 부른다.
const API_WORKER = "yonyoung-api";
const PRODUCTION_API_BASE_URL = "https://api.yonyoung.moveto.kr";

// 운영 라우트(moveto.kr 존). yonyoung.moveto.kr 은 프록시된 AAAA 100:: 레코드이자 Cloudflare for SaaS 의
// 폴백 오리진이고, 학교 도메인은 그 존의 커스텀 호스트네임으로 같은 Worker 로 온다
// (docs/deployment-and-cutover.md).
const PRODUCTION_ROUTES = ["yonyoung.moveto.kr/*", "yonyoung.yonsei.ac.kr/*"];

export default defineConfig(({ mode }) => ({
  worker: defineWorker({
    name: "yonyoung-web",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-20",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    observability: { enabled: true },
    triggers:
      mode === "production"
        ? PRODUCTION_ROUTES.map((pattern) =>
            triggers.fetch({ pattern, zone: "moveto.kr" }),
          )
        : [],
    env: {
      ASSETS: bindings.assets(),
      // KV 네임스페이스 yonyoung-web-cache: "use cache" 데이터 캐시와 태그 무효화(kvDataAdapter).
      VINEXT_KV_CACHE: bindings.kv({ id: "6e17e66b9c004b3483977ee2de5b2ad4" }),
      ...(mode === "production" ? { API: bindings.worker({ worker: API_WORKER }) } : {}),
      API_BASE_URL: bindings.text(process.env.API_BASE_URL ?? PRODUCTION_API_BASE_URL),
      SENTRY_ENVIRONMENT: bindings.text(process.env.SENTRY_ENVIRONMENT ?? "production"),
      PROXY_CLIENT_IP_SECRET: bindings.secret(),
      SENTRY_DSN: bindings.secret(),
    },
  }),
}));
