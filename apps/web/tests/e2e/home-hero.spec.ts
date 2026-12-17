import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { HERO_ACTIVITY_ID, HERO_EXHIBITION_ID } from "./mock-api/seed";
import { PUBLIC_CACHE_WRITE } from "./support/public-cache-write";
import { setMockSession } from "./support/session";

/*
  홈 히어로를 대시보드에서 고르고 홈에서 확인한다.

  공개 읽기는 모의 API 의 기본 상태(namespace "default")를 보므로 이 파일은 기본 상태의 사이트
  설정을 고친다. 그래서 모든 테스트에 PUBLIC_CACHE_WRITE 태그를 달아 playwright.config 의
  home-hero 프로젝트로 다른 테스트가 모두 끝난 뒤에 따로, 한 번에 하나씩 돈다. 저장은 대시보드
  화면으로 해야 서버 액션이 공개 캐시를 갱신한다(모의 API 를 직접 고치면 홈은 캐시된 히어로를
  계속 보여 준다).
*/
test.describe.configure({ mode: "serial" });

type HeroChoice = "latest-exhibition" | "exhibition" | "activity" | "graduation-snap";

const chooseHomeHero = async (
  page: Page,
  context: BrowserContext,
  choice: HeroChoice,
  targetId?: string,
) => {
  await setMockSession(context, { role: "president", namespace: "default" });
  await page.goto("/dashboard/settings/site", { waitUntil: "domcontentloaded" });
  const hero = page.getByTestId("home-hero-settings");
  await page.getByTestId(`home-hero-type-${choice}`).check();
  if (targetId) {
    await page.getByTestId("home-hero-target").selectOption(targetId);
  }
  await page.getByTestId("home-hero-save").click();
  await expect(hero.getByText("홈 첫 화면 설정을 저장했습니다.")).toBeVisible();
};

test.afterEach(async ({ page, context }) => {
  // 다음 테스트(와 다시 돌리는 실행)가 기본 히어로에서 시작하도록 되돌린다.
  await chooseHomeHero(page, context, "latest-exhibition");
});

test(
  "기본 설정이면 가장 최근 전시의 포스터를 자르지 않고 글 옆에 둔다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const link = page.getByTestId("home-hero-exhibition-card-exh-1");
    await expect(link).toHaveAttribute("href", "/archive/exhibitions/exh-1");
    await expect(link).toHaveAttribute("data-hero-layout", "poster");
    const meta = page.getByTestId("home-hero-exhibition-meta");
    await expect(meta).toContainText("Exhibition");
    await expect(meta).toContainText("정기 사진전");
    await expect(meta).toContainText("연세대학교 학생회관");

    const image = page.getByTestId("home-hero-exhibition-image");
    await expect(image).toHaveAttribute("fetchpriority", "high");
    // 세로 포스터는 덮지 않고(cover) 전체를 담는다(contain).
    await expect(image).toHaveCSS("object-fit", "contain");
    // 히어로 제목은 페이지 h1(연영회)보다 앞에 나오므로 제목 요소가 아니다.
    await expect(page.getByRole("heading").first()).toHaveJSProperty("tagName", "H1");
  },
);

test(
  "대시보드에서 고른 전시가 홈 히어로가 된다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", HERO_EXHIBITION_ID);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const link = page.getByTestId(`home-hero-exhibition-card-${HERO_EXHIBITION_ID}`);
    await expect(link).toHaveAttribute(
      "href",
      `/archive/exhibitions/${HERO_EXHIBITION_ID}`,
    );
    await expect(link).toHaveAttribute("data-hero-layout", "poster");
    await expect(page.getByTestId("home-hero-exhibition-meta")).toContainText(
      "가을 소전시",
    );
  },
);

test(
  "대시보드에서 고른 활동은 화면을 덮는 사진으로 보여 준다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "activity", HERO_ACTIVITY_ID);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const link = page.getByTestId(`home-hero-activity-feature-${HERO_ACTIVITY_ID}`);
    await expect(link).toHaveAttribute("href", `/archive/records/${HERO_ACTIVITY_ID}`);
    await expect(link).toHaveAttribute("data-hero-layout", "cover");
    const meta = page.getByTestId("home-hero-activity-meta");
    await expect(meta).toContainText("Activity");
    await expect(meta).toContainText("신입생 환영 출사");
    const image = page.getByTestId("home-hero-activity-image");
    await expect(image).toHaveAttribute("fetchpriority", "high");
    await expect(image).toHaveCSS("object-fit", "cover");
    await expect(page.getByTestId("home-hero-exhibition-meta")).toHaveCount(0);
  },
);

test(
  "대시보드에서 졸업스냅을 고르면 신청 기간과 함께 안내로 이어진다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "graduation-snap");

    await page.goto("/", { waitUntil: "domcontentloaded" });
    const link = page.getByTestId("home-hero-graduation-snap");
    await expect(link).toHaveAttribute("href", "/about/graduation-snap");
    await expect(link).toHaveAttribute("data-hero-layout", "poster");
    const meta = page.getByTestId("home-hero-graduation-snap-meta");
    await expect(meta).toContainText("Graduation Snap");
    await expect(meta).toContainText(DEFAULT_GRADUATION_SNAP.title);
    await expect(meta).toContainText("신청 기간 2026.12.15 - 2027.02.07");
    // 모의 API 의 졸업스냅에는 포스터·대표 사진이 없어 자리 표시가 나온다.
    await expect(link).toContainText("포스터 준비 중");

    await link.click();
    await expect(page).toHaveURL(/\/about\/graduation-snap$/);
    await expect(page.getByTestId("about-graduation-snap-page")).toBeVisible();
  },
);
