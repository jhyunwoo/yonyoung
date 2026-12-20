import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { kvDataAdapter } from "@vinext/cloudflare/cache/kv-data-adapter";
import { readDashboardBuildMeta } from "./scripts/dashboard-build-meta";

export default defineConfig(async () => ({
  define: {
    // Worker에는 git·파일 시스템이 없어 대시보드 버전 정보는 빌드할 때 넣는다
    // (features/dashboard/server/dashboard-runtime-meta.ts).
    __YONYOUNG_BUILD_META__: JSON.stringify(await readDashboardBuildMeta(import.meta.dirname)),
  },
  plugins: [
    vinext({
      cache: { data: kvDataAdapter() },
    }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
}));
