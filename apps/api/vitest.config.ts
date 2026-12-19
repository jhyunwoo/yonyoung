import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/tests/**/*.test.ts", "tests/unit/**/*.test.ts"],
    // 실제 wrangler 워커를 부팅하는 테스트는 vitest.integration.config.ts가 담당한다.
    exclude: ["src/tests/worker.runtime.integration.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      // 선언/조립만 하는 파일은 커버리지 대상에서 제외한다.
      // feature repository는 이 목록에 넣지 않는다 — 영속화 로직은 회귀 게이트 대상이다.
      exclude: [
        "src/app.ts",
        "src/platform/auth/better-auth.ts",
        "src/platform/auth/auth-cli.ts",
        "src/platform/auth/session.ts",
        "src/lib/openapi/descriptions.ts",
        "src/lib/openapi/enrich.ts",
        "src/lib/openapi/merge.ts",
        "src/lib/services/dependencies.ts",
        "src/features/users/user-request.ts",
        "src/platform/db/schema/**",
        "src/platform/db/data-service-composition.ts",
        // Compile-time producer/consumer assertions; executed by `pnpm typecheck` only.
        "src/tests/contract-compatibility.types.ts",
        // Test harness infrastructure; it only removes generated Wrangler output.
        "scripts/clean-generated-dry-run.mjs",
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 70,
      },
    },
  },
});
