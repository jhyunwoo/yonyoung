import { defineConfig, devices } from "@playwright/test";

const HOME_HERO_SPEC = /home-hero\.spec\.ts/;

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
      testIgnore: HOME_HERO_SPEC,
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
      testIgnore: HOME_HERO_SPEC,
    },
    /*
      홈 히어로를 바꾸는 테스트. 공개 읽기는 모의 API 의 기본 상태를 보므로 이 테스트는 기본 상태의
      사이트 설정을 고친다. 다른 테스트가 홈을 보는 동안 바꾸지 않도록 두 프로젝트가 끝난 뒤 따로 돈다
      (앞 프로젝트에 실패가 있으면 Playwright 가 이 프로젝트를 건너뛴다. 이 파일만 돌릴 때는
      `--project=home-hero --no-deps`).
    */
    {
      name: "home-hero",
      use: { ...devices["Desktop Chrome"] },
      testMatch: HOME_HERO_SPEC,
      dependencies: ["desktop-chromium", "mobile-chromium"],
    },
  ],
});
