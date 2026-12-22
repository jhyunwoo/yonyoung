import { bindings, defineConfig, defineWorker, triggers } from "cf/config";
import { createWorkersResponseStoreSelfContainedConfig } from "@vinext/cloudflare/cache/config";

const WORKER_NAME = "yonyoung-web";

// 페이지 응답과 "use cache" 데이터를 Workers Response Store 에 둔다(vite.config.ts 의
// responseStoreAdapter, vinext 권장 방식). 별도 캐시 Worker 없이 이 Worker 안에서 돈다
// (self-contained): 본문은 R2 버킷, 메타데이터·태그는 SQLite Durable Object(CacheMetadata),
// 엣지 사본은 캐시가 켜진 ResponseStoreBinding 진입점의 Workers Cache 에 있다.
// revalidateTag/revalidatePath 는 메타데이터와 엣지 사본을 함께 지운다.
// 예전 KV 네임스페이스 yonyoung-web-cache(6e17e66b…)는 더 쓰지 않는다.
const responseStore = await createWorkersResponseStoreSelfContainedConfig({
  worker: WORKER_NAME,
  bucket: "yonyoung-web-response-store",
});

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
    name: WORKER_NAME,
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
    // 로그·트레이스를 모두 남긴다: Workers Logs(호출 로그 포함, 대시보드 저장), Traces, Issues.
    // 표본은 100% 다. 무료 플랜 한도(하루 이벤트 수)를 넘으면 headSamplingRate 를 낮춘다.
    observability: {
      enabled: true,
      headSamplingRate: 1,
      issues: { enabled: true },
      logs: { enabled: true, headSamplingRate: 1, invocationLogs: true, persist: true },
      traces: { enabled: true, headSamplingRate: 1, persist: true },
    },
    ...responseStore,
    triggers:
      mode === "production"
        ? PRODUCTION_ROUTES.map((pattern) =>
            triggers.fetch({ pattern, zone: "moveto.kr" }),
          )
        : [],
    exports: responseStore.exports,
    env: {
      ...responseStore.env,
      ASSETS: bindings.assets(),
      ...(mode === "production" ? { API: bindings.worker({ worker: API_WORKER }) } : {}),
      API_BASE_URL: bindings.text(process.env.API_BASE_URL ?? PRODUCTION_API_BASE_URL),
      SENTRY_ENVIRONMENT: bindings.text(process.env.SENTRY_ENVIRONMENT ?? "production"),
      PROXY_CLIENT_IP_SECRET: bindings.secret(),
      SENTRY_DSN: bindings.secret(),
    },
  }),
}));
