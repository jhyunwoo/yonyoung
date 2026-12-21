import { bindings, defineConfig, defineWorker, triggers } from "cf/config";
import { createWorkersCacheConfig } from "@vinext/cloudflare/cache/config";

// 페이지 응답(HTML·RSC)을 콜로마다 Workers Cache 에 둔다(vite.config.ts 의 workersCacheCdnAdapter).
// 기본 진입점은 캐시하지 않고 미들웨어·라우팅만 하고, 캐시가 켜진 응답 단계
// (VinextCachedResponse)로 넘긴다. revalidateTag/revalidatePath 는 엣지 사본도 태그로 지운다.
const workersCache = await createWorkersCacheConfig();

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
    // 원격 이미지 크기 측정은 리다이렉트를 따라가지 않으려고 fetch 에 redirect: "error" 를 쓴다
    // (features/media/server/remote-image-dimensions.ts). Workers 는 이 플래그 없이는 그 값을
    // 거부해 측정이 늘 실패했고, 실패 캐시 수명(minutes) 때문에 홈·전시 목록이 1분마다 다시 렌더됐다.
    compatibilityFlags: ["fetch_redirect_error"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    observability: { enabled: true },
    ...workersCache,
    triggers:
      mode === "production"
        ? PRODUCTION_ROUTES.map((pattern) =>
            triggers.fetch({ pattern, zone: "moveto.kr" }),
          )
        : [],
    exports: workersCache.exports,
    env: {
      ...workersCache.env,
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
