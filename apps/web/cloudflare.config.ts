import { bindings, defineConfig, defineWorker } from "cf/config";

// 운영 API Worker. 웹 서버가 부르는 API 요청은 이 서비스 바인딩으로 같은 Cloudflare 안에서 바로 간다
// (server/http/api-fetch.ts). 로컬 dev·e2e(mode가 production이 아님)에는 바인딩을 두지 않고
// API_BASE_URL(로컬 wrangler dev 또는 모의 API)로 부른다.
const API_WORKER = "yonyoung-api";
const PRODUCTION_API_BASE_URL = "https://api.yonyoung.moveto.kr";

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
