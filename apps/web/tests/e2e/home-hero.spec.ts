import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import {
  HERO_ACTIVITY_ID,
  HERO_EXHIBITION_2_ID,
  HERO_EXHIBITION_ID,
} from "./mock-api/seed";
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

/**
 * 활동은 대상 하나, 전시는 보여 줄 순서대로 여러 개를 고른다. 설정 화면에는 이제 최근 전시(자동)와
 * 직접 고르기만 있으므로, 전시·활동·졸업스냅은 직접 고르기 목록에 그것만 넣어 고른다.
 */
const chooseHomeHero = async (
  page: Page,
  context: BrowserContext,
  choice: HeroChoice,
  targetIds: string[] = [],
) => {
  await setMockSession(context, { role: "president", namespace: "default" });
  await page.goto("/dashboard/settings/site", { waitUntil: "domcontentloaded" });
  const hero = page.getByTestId("home-hero-settings");
  if (choice === "latest-exhibition") {
    await page.getByTestId("home-hero-type-latest-exhibition").check();
  } else {
    await page.getByTestId("home-hero-type-custom").check();
    // 저장된 목록을 비우고 새로 고른다.
    const remove = page.getByTestId("home-hero-item-0-remove");
    while ((await remove.count()) > 0) {
      await remove.click();
    }
    const add = page.getByTestId("home-hero-item-add");
    if (choice === "graduation-snap") {
      await add.selectOption("graduation_snap");
    }
    for (const id of targetIds) {
      await add.selectOption(`${choice}:${id}`);
    }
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
    await chooseHomeHero(page, context, "exhibition", [HERO_EXHIBITION_ID]);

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
    // 하나만 골랐으면 넘기지 않는다(회전 영역 · 점이 없다).
    await expect(page.getByTestId("home-hero-carousel")).toHaveCount(0);
  },
);

test(
  "고른 전시 여러 개는 고른 순서대로 넘기고, 점으로 고른 장을 보여 준다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", [
      HERO_EXHIBITION_2_ID,
      HERO_EXHIBITION_ID,
    ]);

    await page.goto("/", { waitUntil: "load" });
    const carousel = page.getByTestId("home-hero-carousel");
    await expect(carousel).toHaveAttribute("aria-roledescription", "carousel");
    await expect(carousel).toHaveAccessibleName("홈 첫 화면");
    await expect(page.getByTestId("home-hero-carousel-slides")).toHaveAttribute(
      "aria-live",
      "off",
    );
    await expect(carousel.locator('[aria-roledescription="slide"]')).toHaveCount(2);
    const first = page.getByTestId("home-hero-slide-0");
    const second = page.getByTestId("home-hero-slide-1");
    await expect(first).toHaveAttribute("aria-label", "1 / 2");
    await expect(second).toHaveAttribute("aria-label", "2 / 2");

    // 첫 장은 서버가 그린 LCP 다. 다음 장은 lazy 이고, page load 뒤에 받을 차례가 된다.
    const firstLink = first.getByTestId(
      `home-hero-exhibition-card-${HERO_EXHIBITION_2_ID}`,
    );
    await expect(firstLink).toBeVisible();
    await expect(first.getByTestId("home-hero-exhibition-meta")).toContainText(
      "봄 소전시",
    );
    await expect(first.getByTestId("home-hero-exhibition-image")).toHaveAttribute(
      "fetchpriority",
      "high",
    );
    const secondImage = second.getByTestId("home-hero-exhibition-image");
    await expect(secondImage).toHaveAttribute("loading", "lazy");
    await expect(secondImage).not.toHaveAttribute("fetchpriority", /.+/);
    await expect(second).toHaveAttribute("aria-hidden", "true");
    await expect(second).toHaveAttribute("data-hero-image", "load");
    const heightBefore = (await carousel.boundingBox())?.height;

    // 장 밑에는 장 수만큼의 점만 있다(진행 막대 · 멈춤 버튼은 없다).
    await expect(
      carousel.locator('[data-testid^="home-hero-carousel-dot-"]'),
    ).toHaveCount(2);
    await expect(page.getByTestId("home-hero-carousel-progress")).toHaveCount(0);
    await expect(page.getByTestId("home-hero-carousel-toggle")).toHaveCount(0);
    await expect(carousel.getByRole("button")).toHaveCount(2);
    const firstDot = page.getByTestId("home-hero-carousel-dot-0");
    const secondDot = page.getByTestId("home-hero-carousel-dot-1");
    await expect(firstDot).toHaveAttribute("aria-current", "true");
    await expect(secondDot).toHaveAccessibleName("2번째 장 보기: 가을 소전시");
    // 키보드로 옮긴 포커스(:focus-visible)가 안에 있으면 멈추고, 장 목록을 읽게 한다.
    await firstDot.focus();
    await page.keyboard.press("Tab");
    await expect(secondDot).toBeFocused();
    await expect(carousel).toHaveAttribute("data-paused", "");
    await expect(page.getByTestId("home-hero-carousel-slides")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    await secondDot.blur();
    await page.mouse.move(0, 0);
    await expect(carousel).not.toHaveAttribute("data-paused", /.*/);

    await secondDot.click();

    await expect(secondDot).toHaveAttribute("aria-current", "true");
    await expect(firstDot).not.toHaveAttribute("aria-current", /.+/);
    // 커튼이 다 열리면 이전 장은 치워진다.
    await expect(second).toHaveAttribute("data-hero-slide-state", "current");
    await expect(first).toHaveAttribute("data-hero-slide-state", "hidden");
    await expect(first).toHaveAttribute("aria-hidden", "true");
    await expect(
      second.getByTestId(`home-hero-exhibition-card-${HERO_EXHIBITION_ID}`),
    ).toBeVisible();
    await expect(second.getByTestId("home-hero-exhibition-meta")).toContainText(
      "가을 소전시",
    );
    await expect(firstLink).toBeHidden();
    // 모든 장이 한 칸에 겹쳐 있어 넘겨도 높이가 그대로다.
    expect((await carousel.boundingBox())?.height).toBe(heightBefore);

    // 점을 누른 뒤로는 포인터가 빠져도 멈춘 채이고, 7초가 지나도 넘기지 않는다.
    await secondDot.blur();
    await page.mouse.move(0, 0);
    await expect(carousel).toHaveAttribute("data-paused", "");
    await expect(page.getByTestId("home-hero-carousel-slides")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    await page.waitForTimeout(8_000);
    await expect(secondDot).toHaveAttribute("aria-current", "true");
  },
);

test(
  "마우스를 올려 두면 7초가 지나도 넘기지 않고, 빠지면 이어서 넘긴다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", [
      HERO_EXHIBITION_2_ID,
      HERO_EXHIBITION_ID,
    ]);

    await page.goto("/", { waitUntil: "load" });
    const carousel = page.getByTestId("home-hero-carousel");
    const slideList = page.getByTestId("home-hero-carousel-slides");
    await expect(slideList).toHaveAttribute("aria-live", "off");

    await page.getByTestId("home-hero-slide-0").hover();
    await expect(carousel).toHaveAttribute("data-paused", "");
    await expect(slideList).toHaveAttribute("aria-live", "polite");
    await page.waitForTimeout(8_000);
    await expect(page.getByTestId("home-hero-carousel-dot-0")).toHaveAttribute(
      "aria-current",
      "true",
    );

    await page.mouse.move(0, 0);
    await expect(carousel).not.toHaveAttribute("data-paused", /.*/);
    await expect(slideList).toHaveAttribute("aria-live", "off");
    await expect(page.getByTestId("home-hero-carousel-dot-1")).toHaveAttribute(
      "aria-current",
      "true",
      { timeout: 10_000 },
    );
  },
);

test(
  "전환 중에 누른 점은 전환이 끝난 뒤에 적용한다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", [
      HERO_EXHIBITION_2_ID,
      HERO_EXHIBITION_ID,
    ]);

    await page.goto("/", { waitUntil: "load" });
    const first = page.getByTestId("home-hero-slide-0");
    const second = page.getByTestId("home-hero-slide-1");
    await page.getByTestId("home-hero-carousel-dot-1").click();
    await expect(second).toHaveAttribute("data-hero-slide-state", "entering");
    // 커튼이 열리는 동안 첫 장 점을 누르면, 다 열린 뒤에 첫 장으로 돌아간다.
    await page.getByTestId("home-hero-carousel-dot-0").click();
    await expect(first).toHaveAttribute("data-hero-slide-state", "current");
    await expect(second).toHaveAttribute("data-hero-slide-state", "hidden");
    await expect(page.getByTestId("home-hero-carousel-dot-0")).toHaveAttribute(
      "aria-current",
      "true",
    );
  },
);

test(
  "고른 전시 여러 개는 7초마다 저절로 넘어간다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", [
      HERO_EXHIBITION_2_ID,
      HERO_EXHIBITION_ID,
    ]);

    await page.goto("/", { waitUntil: "load" });
    const carousel = page.getByTestId("home-hero-carousel");
    await expect(carousel).not.toHaveAttribute("data-paused", /.*/);
    await expect(page.getByTestId("home-hero-carousel-dot-1")).toHaveAttribute(
      "aria-current",
      "true",
      { timeout: 10_000 },
    );
    await expect(page.getByTestId("home-hero-slide-1")).toHaveAttribute(
      "data-hero-slide-state",
      "current",
    );
  },
);

test(
  "움직임 줄이기 설정이면 저절로 넘기지 않고, 점으로는 넘긴다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "exhibition", [
      HERO_EXHIBITION_2_ID,
      HERO_EXHIBITION_ID,
    ]);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/", { waitUntil: "load" });
    // 장은 점으로만 넘어가므로 화면 낭독기가 읽는다.
    await expect(page.getByTestId("home-hero-carousel-slides")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    // 타이머가 숨겨져 7초가 지나도 넘어가지 않는다.
    await page.mouse.move(0, 0);
    await page.waitForTimeout(8_000);
    await expect(page.getByTestId("home-hero-carousel-dot-0")).toHaveAttribute(
      "aria-current",
      "true",
    );

    await page.getByTestId("home-hero-carousel-dot-1").click();
    await expect(page.getByTestId("home-hero-slide-1")).toHaveAttribute(
      "data-hero-slide-state",
      "current",
    );
    await page.emulateMedia({ reducedMotion: null });
  },
);

test(
  "대시보드에서 고른 활동은 화면을 덮는 사진으로 보여 준다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await chooseHomeHero(page, context, "activity", [HERO_ACTIVITY_ID]);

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
