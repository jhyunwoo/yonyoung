import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { HERO_ACTIVITY_ID, HERO_EXHIBITION_ID } from "./mock-api/seed";
import { PUBLIC_CACHE_WRITE } from "./support/public-cache-write";
import { setMockSession } from "./support/session";

/*
  홈 히어로를 직접 고르기로 전시 · 졸업스냅 · 활동을 섞어 고르고 홈에서 차례로 넘기는지 본다.

  home-hero.spec.ts 와 같이 모의 API 의 기본 상태(namespace "default")의 사이트 설정을 대시보드로
  고치므로 PUBLIC_CACHE_WRITE 태그를 달아 home-hero 프로젝트에서 따로, 한 번에 하나씩 돈다.
*/
test.describe.configure({ mode: "serial" });

const openHeroSettings = async (page: Page, context: BrowserContext) => {
  await setMockSession(context, { role: "president", namespace: "default" });
  await page.goto("/dashboard/settings/site", { waitUntil: "domcontentloaded" });
};

const saveHeroSettings = async (page: Page) => {
  await page.getByTestId("home-hero-save").click();
  await expect(
    page.getByTestId("home-hero-settings").getByText("홈 첫 화면 설정을 저장했습니다."),
  ).toBeVisible();
};

test.afterEach(async ({ page, context }) => {
  // 다음 테스트(와 다시 돌리는 실행)가 기본 히어로에서 시작하도록 되돌린다.
  await openHeroSettings(page, context);
  await page.getByTestId("home-hero-type-latest-exhibition").check();
  await saveHeroSettings(page);
});

test(
  "직접 고른 전시 · 졸업스냅 · 활동을 고른 순서대로 섞어 넘긴다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context }) => {
    await openHeroSettings(page, context);
    await page.getByTestId("home-hero-type-custom").check();
    const remove = page.getByTestId("home-hero-item-0-remove");
    while ((await remove.count()) > 0) {
      await remove.click();
    }
    const add = page.getByTestId("home-hero-item-add");
    await add.selectOption(`exhibition:${HERO_EXHIBITION_ID}`);
    await add.selectOption("graduation_snap");
    await add.selectOption(`activity:${HERO_ACTIVITY_ID}`);
    await saveHeroSettings(page);

    // 다시 열면 저장한 목록이 종류와 함께 그 순서로 나온다.
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("home-hero-type-custom")).toBeChecked();
    await expect(page.getByTestId("home-hero-item-0-kind")).toHaveText("전시");
    await expect(page.getByTestId("home-hero-item-0")).toContainText("가을 소전시");
    await expect(page.getByTestId("home-hero-item-1-kind")).toHaveText("졸업스냅");
    await expect(page.getByTestId("home-hero-item-2-kind")).toHaveText("활동");
    await expect(page.getByTestId("home-hero-item-2")).toContainText("신입생 환영 출사");

    await page.goto("/", { waitUntil: "load" });
    const carousel = page.getByTestId("home-hero-carousel");
    await expect(carousel.locator('[aria-roledescription="slide"]')).toHaveCount(3);
    const [first, second, third] = [0, 1, 2].map((index) =>
      page.getByTestId(`home-hero-slide-${index}`),
    );

    // 첫 장: 전시 포스터(LCP)
    const exhibitionLink = first.getByTestId(
      `home-hero-exhibition-card-${HERO_EXHIBITION_ID}`,
    );
    await expect(exhibitionLink).toBeVisible();
    await expect(exhibitionLink).toHaveAttribute("data-hero-layout", "poster");
    await expect(first.getByTestId("home-hero-exhibition-image")).toHaveAttribute(
      "fetchpriority",
      "high",
    );
    // 둘째 장: 졸업스냅(모의 API 에는 포스터가 없어 자리 표시)
    const snapLink = second.getByTestId("home-hero-graduation-snap");
    await expect(snapLink).toHaveAttribute("data-hero-layout", "poster");
    await expect(second.getByTestId("home-hero-graduation-snap-meta")).toContainText(
      DEFAULT_GRADUATION_SNAP.title,
    );
    // 셋째 장: 활동 전면 사진. 받을 차례가 아니어서 아직 받지 않는다(포스터와 같다).
    const activityLink = third.getByTestId(
      `home-hero-activity-feature-${HERO_ACTIVITY_ID}`,
    );
    await expect(activityLink).toHaveAttribute("data-hero-layout", "cover");
    const activityImage = third.getByTestId("home-hero-activity-image");
    await expect(third).toHaveAttribute("data-hero-image", "defer");
    await expect(activityImage).toHaveAttribute("loading", "lazy");
    await expect(activityImage).toHaveCSS("display", "none");
    const heightBefore = (await carousel.boundingBox())?.height;

    await page.getByTestId("home-hero-carousel-dot-2").click();
    await expect(third).toHaveAttribute("data-hero-slide-state", "current");
    await expect(first).toHaveAttribute("data-hero-slide-state", "hidden");
    await expect(activityLink).toBeVisible();
    await expect(activityImage).not.toHaveCSS("display", "none");
    await expect(activityImage).toHaveCSS("object-fit", "cover");
    await expect(third.getByTestId("home-hero-activity-meta")).toContainText(
      "신입생 환영 출사",
    );
    // 전면 사진 장도 포스터 장과 겹친 칸을 다 채워, 밑에 깔린 장이 아래로 비치지 않는다.
    const slideBox = await third.boundingBox();
    const linkBox = await activityLink.boundingBox();
    expect(linkBox?.height).toBe(slideBox?.height);
    // 넘겨도 높이는 그대로다.
    expect((await carousel.boundingBox())?.height).toBe(heightBefore);

    await page.getByTestId("home-hero-carousel-dot-1").click();
    await expect(second).toHaveAttribute("data-hero-slide-state", "current");
    await expect(snapLink).toBeVisible();
    await expect(snapLink).toContainText("포스터 준비 중");
  },
);
