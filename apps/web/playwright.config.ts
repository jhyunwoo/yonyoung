import { defineConfig, devices } from "@playwright/test";
import { PUBLIC_CACHE_WRITE } from "./tests/e2e/support/public-cache-write";

const PUBLIC_CACHE_WRITE_GREP = new RegExp(PUBLIC_CACHE_WRITE);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? "dot" : "list",
  outputDir: "test-results/playwright",
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.03,
    },
  },
  use: {
    baseURL: "http://127.0.0.1:3005",
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "pnpm tsx tests/e2e/mock-api/server.ts",
      url: "http://127.0.0.1:4010/__test/health",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        MOCK_API_PORT: "4010",
      },
    },
    {
      /*
        vinext 로 Worker 를 빌드해 로컬 workerd(vite preview)에서 띄운다. `--mode e2e` 는 운영 API 서비스
        바인딩 없이 빌드해 API_BASE_URL(모의 API)로 부르게 한다(cloudflare.config.ts). 빌드 산출물을
        먼저 지워 이전 빌드의 자산이 섞이지 않게 한다. 데이터 캐시(KV)는 preview 가 로컬에 시뮬레이션한다.
      */
      command:
        "rm -rf .cloudflare/output .cloudflare/state dist && pnpm exec vite build --mode e2e && pnpm exec vite preview --mode e2e --host 127.0.0.1 --port 3005",
      url: "http://127.0.0.1:3005",
      reuseExistingServer: !process.env.CI,
      timeout: 420_000,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        API_BASE_URL: "http://127.0.0.1:4010",
        NEXT_PUBLIC_SITE_URL: "http://127.0.0.1:3005",
      },
    },
  ],
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
      grepInvert: PUBLIC_CACHE_WRITE_GREP,
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
      grepInvert: PUBLIC_CACHE_WRITE_GREP,
    },
    /*
      대시보드에서 저장까지 하는 테스트(@public-cache-write, tests/e2e/support/public-cache-write.ts).
      저장이 공개 캐시 태그를 서버 전체에서 버리므로 다른 테스트가 공개 페이지를 보는 동안 돌지
      않게, 두 프로젝트가 끝난 뒤 한 워커로 하나씩 돈다. 홈 히어로 테스트는 공개 읽기가 보는
      모의 API 의 기본 상태까지 고친다. 데스크톱(home-hero)이 끝난 뒤 모바일(home-hero-mobile)이
      이어서 돈다. 앞 프로젝트에 실패가 있으면 Playwright 가 뒤 프로젝트를 건너뛴다. 이것만 돌릴
      때는 `--project=home-hero --project=home-hero-mobile --no-deps --workers=1`(--no-deps 는 둘의
      순서도 풀므로 --workers=1 로 하나씩 돌린다).
    */
    {
      name: "home-hero",
      use: { ...devices["Desktop Chrome"] },
      grep: PUBLIC_CACHE_WRITE_GREP,
      workers: 1,
      dependencies: ["desktop-chromium", "mobile-chromium"],
    },
    {
      name: "home-hero-mobile",
      use: { ...devices["Pixel 7"] },
      grep: PUBLIC_CACHE_WRITE_GREP,
      workers: 1,
      dependencies: ["home-hero"],
    },
  ],
});
