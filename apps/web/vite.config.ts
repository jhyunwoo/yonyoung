import { defineConfig, type UserConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { kvDataAdapter } from "@vinext/cloudflare/cache/kv-data-adapter";
import { workersCacheCdnAdapter } from "@vinext/cloudflare/cache/workers-cache-cdn-adapter";
import { readDashboardBuildMeta } from "./scripts/dashboard-build-meta";

export default defineConfig(async (): Promise<UserConfig> => ({
  define: {
    // Worker에는 git·파일 시스템이 없어 대시보드 버전 정보는 빌드할 때 넣는다
    // (features/dashboard/server/dashboard-runtime-meta.ts).
    __YONYOUNG_BUILD_META__: JSON.stringify(
      await readDashboardBuildMeta(import.meta.dirname),
    ),
  },
  // 브라우저 소스맵은 Sentry 에 올릴 때만 만들고(참조 주석 없이), 올린 뒤 지운다(scripts/upload-sourcemaps.mjs).
  environments: {
    client: { build: { sourcemap: process.env.SENTRY_AUTH_TOKEN ? "hidden" : false } },
  },
  plugins: [
    vinext({
      // cdn: 페이지 응답을 콜로의 Workers Cache 에서 바로 돌려준다(cloudflare.config.ts).
      // data: "use cache" 데이터와 태그는 KV 에 둔다.
      cache: { cdn: workersCacheCdnAdapter(), data: kvDataAdapter() },
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
}));
