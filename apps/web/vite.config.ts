import { defineConfig, type UserConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { responseStoreAdapter } from "@vinext/cloudflare/cache/response-store-adapter";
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
      // 페이지 응답과 "use cache" 데이터를 Workers Response Store 에 둔다(cloudflare.config.ts).
      // 메타데이터 Durable Object 는 방문자가 있는 아시아·태평양에 처음 만든다.
      cache: responseStoreAdapter({ mode: "self-contained", locationHint: "apac" }),
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
}));
