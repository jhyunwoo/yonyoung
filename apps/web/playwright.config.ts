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
        빌드 전에 Next 의 fetch 캐시(.next/cache/fetch-cache)를 지운다. 빌드가 같은 주소(4010)로
        받아 둔 모의 API 응답을 다음 빌드에서 15분 동안 다시 쓰므로, 시드나 계약을 바꾼 직후에는
        예전 응답으로 정적 페이지를 굽는다(졸업스냅에 version 이 생긴 뒤 옛 응답이 계약에 맞지 않아
        안내 페이지가 기본 내용으로 구워진 일이 있었다).
      */
      command:
        "rm -rf .next/cache/fetch-cache && pnpm build && pnpm start --hostname 127.0.0.1 --port 3005",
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
