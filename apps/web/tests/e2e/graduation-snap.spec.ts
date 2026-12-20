import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { waitForHydration } from "./support/hydration";

/*
  졸업스냅 안내·포트폴리오 공개 페이지.

  공개 읽기는 캐시되므로 mock API 의 기본(namespace 없는) 상태를 그대로 읽는다 — 시안 기본 내용에
  포트폴리오 사진 3장을 더한 것이다(mock-api/seed.ts). 이 파일은 그 상태를 바꾸지 않는다.

  신청 마감은 브라우저 시각으로 정하므로(apply-button.tsx) 데이터를 바꾸지 않고 page.clock 으로 확인한다.
  기본 신청 마감일은 2027-02-07 이다.
*/

const APPLY_TEST_IDS = [
  "graduation-snap-cta-apply-top",
  "graduation-snap-cta-apply-bottom",
];

const expectOpenApplyLink = async (page: Page, testId: string) => {
  const link = page.getByTestId(testId);
  await expect(link).toHaveAttribute("data-state", "open");
  await expect(link).toHaveText(DEFAULT_GRADUATION_SNAP.applyButtonLabel);
  await expect(link).toHaveAttribute("href", DEFAULT_GRADUATION_SNAP.applyUrl);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
};

const expectClosedApplyButton = async (page: Page, testId: string) => {
  const closed = page.getByTestId(testId);
  await expect(closed).toHaveAttribute("data-state", "closed");
  await expect(closed).toHaveText("신청 마감");
  await expect(closed).not.toHaveAttribute("href");
  expect(await closed.evaluate((node) => node.tagName)).not.toBe("A");
};

test("안내 페이지가 저장된 내용으로 여섯 구역을 그린다", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-20T12:00:00+09:00"));
  await page.goto("/about/graduation-snap");

  await expect(page.getByText("Yonyoung Graduation Snap", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    DEFAULT_GRADUATION_SNAP.title,
  );
  await expect(page.getByText("2026.12.15 - 2027.02.07")).toBeVisible();
  await expect(page.getByText("2026.12.21 - 2027.02.14")).toBeVisible();
  // 포스터가 아직 없으면 자리 표시를 보여 준다
  await expect(page.getByTestId("graduation-snap-poster")).toContainText(
    "포스터 준비 중",
  );

  for (const testId of APPLY_TEST_IDS) {
    await expectOpenApplyLink(page, testId);
  }
  const contact = page.getByTestId("graduation-snap-cta-contact");
  await expect(contact).toHaveAttribute("href", DEFAULT_GRADUATION_SNAP.contactUrl);
  await expect(contact).toHaveAttribute("rel", "noopener noreferrer");

  const packages = page.getByTestId("graduation-snap-packages");
  await expect(packages.getByRole("article")).toHaveCount(2);
  await expect(packages).toContainText("80,000원");
  await expect(packages).toContainText("친구와 함께!");
  await expect(
    page.getByTestId("graduation-snap-steps").getByRole("listitem"),
  ).toHaveCount(4);
  const notices = page.getByTestId("graduation-snap-notices");
  await expect(
    page.getByRole("heading", { level: 2, name: DEFAULT_GRADUATION_SNAP.noticeTitle }),
  ).toBeVisible();
  // 안내 카드 본문은 리치 텍스트다. 안의 외부 링크도 새 탭으로 열린다.
  const rentalLink = notices.getByRole("link", { name: "여기" });
  await expect(rentalLink).toHaveAttribute("target", "_blank");
  await expect(rentalLink).toHaveAttribute("rel", /noopener/);
  await expect(page.getByTestId("graduation-snap-closing")).toContainText(
    DEFAULT_GRADUATION_SNAP.closingTitle,
  );
  await expect(page.getByText(`— by ${DEFAULT_GRADUATION_SNAP.credit} —`)).toBeVisible();
});

test("헤더 ABOUT 메뉴에서 졸업스냅 프로젝트로 간다", async ({ page }) => {
  await page.goto("/");
  // 하이드레이션 전에는 데스크톱 부모 링크 클릭이 그냥 이동한다(site-header.spec.ts 참고)
  await expect(page.getByTestId("public-nav-desktop-archive-submenu")).not.toHaveClass(
    /parent-hovered/,
  );

  const toggle = page.getByTestId("public-nav-toggle");
  if (await toggle.isVisible()) {
    await toggle.click();
    await page
      .getByTestId("public-nav-mobile")
      .getByRole("link", { name: "졸업스냅 프로젝트", exact: true })
      .click();
  } else {
    await page.getByTestId("public-nav-desktop-about").click();
    await page
      .getByTestId("public-nav-desktop-about-submenu")
      .getByRole("link", { name: "졸업스냅 프로젝트", exact: true })
      .click();
  }

  await expect(page).toHaveURL(/\/about\/graduation-snap$/);
  await expect(page.getByTestId("about-graduation-snap-page")).toBeVisible();
});

test("대표 사진으로 포트폴리오에 가고, 사진을 크게 보고, 안내로 돌아온다", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2026-12-20T12:00:00+09:00"));
  await page.goto("/about/graduation-snap");
  await page.getByTestId("graduation-snap-portfolio-link").click();

  await expect(page).toHaveURL(/\/about\/graduation-snap\/portfolio$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("졸업스냅 포트폴리오");
  await expect(
    page.getByText(DEFAULT_GRADUATION_SNAP.portfolioDescription),
  ).toBeVisible();

  const gallery = page.getByTestId("graduation-snap-portfolio-gallery");
  await expect(gallery.getByRole("listitem")).toHaveCount(3);
  // 저장된 원본 비율로 칸을 잡는다. 크기를 모르는 사진은 3:4 로 시작한다.
  const ratios = await gallery.getByRole("listitem").evaluateAll((nodes) =>
    nodes.map((node) => {
      const { width, height } = node.getBoundingClientRect();
      return width / height;
    }),
  );
  expect(ratios[0]).toBeCloseTo(1448 / 1920, 2);
  expect(ratios[1]).toBeCloseTo(1080 / 1920, 2);
  expect(ratios[2]).toBeCloseTo(3 / 4, 2);
  // 열을 위에서 아래로 채우므로 첫 줄에 있다고 확실한 첫 사진만 바로 받는다.
  const images = gallery.locator("img");
  await expect(images.nth(0)).toHaveAttribute("loading", "eager");
  await expect(images.nth(0)).toHaveAttribute("fetchpriority", "high");
  await expect(images.nth(1)).toHaveAttribute("loading", "lazy");
  await expect(images.nth(2)).toHaveAttribute("loading", "lazy");

  await waitForHydration(page, page.getByTestId("graduation-snap-portfolio-photo-2"));
  await page.getByTestId("graduation-snap-portfolio-photo-2").click();
  await expect(page.getByTestId("gallery-lightbox")).toBeVisible();
  await expect(page.getByTestId("gallery-lightbox-counter")).toHaveText("2 / 3");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("gallery-lightbox")).toBeHidden();

  await expectOpenApplyLink(page, "graduation-snap-portfolio-cta-apply");
  await expect(page.getByTestId("graduation-snap-portfolio-closing")).toContainText(
    "신청 기간 2026.12.15 - 2027.02.07",
  );

  await page.getByTestId("graduation-snap-portfolio-back").click();
  await expect(page).toHaveURL(/\/about\/graduation-snap$/);
});

test.describe("신청 마감", () => {
  test("마감일 당일 밤에는 아직 신청할 수 있다", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2027-02-07T23:59:00+09:00"));
    await page.goto("/about/graduation-snap");

    for (const testId of APPLY_TEST_IDS) {
      await expectOpenApplyLink(page, testId);
    }
  });

  test("마감일이 지나면 모든 신청 버튼이 링크가 아닌 신청 마감이 된다", async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date("2027-02-08T00:00:00+09:00"));
    await page.goto("/about/graduation-snap");

    for (const testId of APPLY_TEST_IDS) {
      await expectClosedApplyButton(page, testId);
    }
    // 문의 링크는 마감과 무관하다
    await expect(page.getByTestId("graduation-snap-cta-contact")).toHaveAttribute(
      "href",
      DEFAULT_GRADUATION_SNAP.contactUrl,
    );

    await page.goto("/about/graduation-snap/portfolio");
    await expectClosedApplyButton(page, "graduation-snap-portfolio-cta-apply");
  });
});
