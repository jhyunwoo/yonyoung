import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";

import { HERO_EXHIBITION_ID } from "./mock-api/seed";
import { PUBLIC_CACHE_WRITE } from "./support/public-cache-write";
import { setMockSession } from "./support/session";
import { getMockState, resetMockState } from "./support/state-assert";

const MOCK_API_BASE_URL = "http://127.0.0.1:4010";

/*
  졸업스냅 편집기와 홈 첫 화면 선택(대시보드).
  테스트마다 mock API 의 namespace 를 따로 쓰지만, 이것은 모의 API 의 상태만 나눈다. 저장이
  성공하면 서버 액션이 Next 의 공개 캐시 태그를 서버 전체에서 버리므로, 저장까지 하는 테스트는
  PUBLIC_CACHE_WRITE 태그를 달아 home-hero 프로젝트에서 따로 돈다(support/public-cache-write.ts).
  저장이 실패하는 테스트(필수 칸, 충돌)는 태그를 버리지 않아 다른 테스트와 함께 돈다.

  CSP connect-src 는 동일 출처와 R2 만 허용하므로, admin-uploads.spec.ts 처럼 presign 응답의
  업로드 URL 을 같은 출처의 가짜 경로로 바꾸고 그 PUT 을 브라우저 단에서 200 으로 응답한다.
*/

// 1×1 PNG
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const pngFile = (name: string) => ({ name, mimeType: "image/png", buffer: PNG_BYTES });

const routeUploadsToSameOrigin = async (page: Page) => {
  await page.route("**/api/*/presign/**", async (route) => {
    const upstream = await route.fetch();
    if (!upstream.ok()) {
      await route.fulfill({ response: upstream });
      return;
    }

    const json = (await upstream.json()) as {
      data: { uploadUrl: string; objectKey: string };
    };
    json.data.uploadUrl = new URL(
      `/__e2e-upload/${encodeURIComponent(json.data.objectKey)}`,
      page.url(),
    ).toString();
    await route.fulfill({ response: upstream, json });
  });
  await page.route("**/__e2e-upload/**", (route) => route.fulfill({ status: 200 }));
};

test("설정 목록에서 졸업스냅 편집기로 간다", async ({ page, context }) => {
  await setMockSession(context, { role: "president" });

  await page.goto("/dashboard/settings", { waitUntil: "domcontentloaded" });
  await page
    .getByRole("link", { name: /졸업스냅 프로젝트/ })
    .first()
    .click();

  await expect(page).toHaveURL(/\/dashboard\/settings\/graduation-snap$/);
  await expect(page.getByLabel("페이지 제목")).toHaveValue(DEFAULT_GRADUATION_SNAP.title);
});

test(
  "졸업스냅 내용을 고치고 사진을 올려 저장한다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context, request }, testInfo) => {
    const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-graduation-snap`;
    await resetMockState(request, namespace);
    await setMockSession(context, { role: "president", namespace });

    await page.goto("/dashboard/settings/graduation-snap", {
      waitUntil: "domcontentloaded",
    });
    await routeUploadsToSameOrigin(page);

    const before = await getMockState(request, namespace);
    // 입력은 하이드레이션이 끝날 때까지 막혀 있다. fill 은 풀릴 때까지 기다린다.
    await page.getByLabel("페이지 제목").fill("2027 연영회 졸업스냅");
    await page.getByLabel("신청 버튼 문구").fill("지금 신청하기");
    await expect(page.getByTestId("graduation-snap-public-link")).toHaveAttribute(
      "href",
      "/about/graduation-snap",
    );

    await page.getByTestId("graduation-snap-package-add").click();
    const packages = page.getByTestId("graduation-snap-packages-editor");
    await packages.getByLabel("이름", { exact: true }).last().fill("단체");
    await packages.getByLabel("가격", { exact: true }).last().fill("120,000원");
    await page.getByTestId("graduation-snap-package-3-detail-add").click();
    await packages.getByLabel("항목 이름", { exact: true }).last().fill("인원");
    await packages.getByLabel("내용", { exact: true }).last().fill("4인까지");
    await page.getByTestId("graduation-snap-step-4-remove").click();

    await page
      .getByTestId("graduation-snap-poster-cover-select")
      .locator("xpath=following-sibling::input[@type='file']")
      .setInputFiles(pngFile("poster.png"));
    await page
      .getByTestId("graduation-snap-portfolio-input")
      .setInputFiles([pngFile("p1.png"), pngFile("p2.png")]);

    await page.getByTestId("graduation-snap-save").click();
    await expect(page.getByText("졸업스냅 내용을 저장했습니다")).toBeVisible();

    const { graduationSnap } = await getMockState(request, namespace);
    expect(graduationSnap.title).toBe("2027 연영회 졸업스냅");
    expect(graduationSnap.applyButtonLabel).toBe("지금 신청하기");
    expect(graduationSnap.packages).toHaveLength(3);
    expect(graduationSnap.packages[2]).toEqual({
      name: "단체",
      badge: null,
      price: "120,000원",
      details: [{ label: "인원", value: "4인까지" }],
    });
    expect(graduationSnap.deliverySteps).toEqual(
      before.graduationSnap.deliverySteps.slice(0, 3),
    );
    expect(graduationSnap.posterImage).toEqual({
      imageUrl: expect.stringContaining("poster.png"),
      width: 1,
      height: 1,
    });
    expect(graduationSnap.featureImage).toBeNull();
    // 기존 사진은 순서와 크기를 그대로 두고 새 사진이 뒤에 붙는다
    expect(graduationSnap.portfolioImages.slice(0, 3)).toEqual(
      before.graduationSnap.portfolioImages,
    );
    expect(graduationSnap.portfolioImages.slice(3).map((image) => image.width)).toEqual([
      1, 1,
    ]);
    // 손대지 않은 항목도 남는다. 안내 본문은 리치 텍스트 에디터가 불러오면서 Tiptap 모양
    // (<li><p>…</p></li>)으로 다시 쓰므로 HTML 대신 제목과 글자만 비교한다.
    const readNotices = (notices: typeof graduationSnap.notices) =>
      notices.map((notice) => ({
        title: notice.title,
        text: notice.bodyHtml.replace(/<[^>]+>/g, ""),
      }));
    expect(readNotices(graduationSnap.notices)).toEqual(
      readNotices(before.graduationSnap.notices),
    );
  },
);

test("필수 칸을 비우면 저장하지 않는다", async ({ page, context, request }, testInfo) => {
  const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-graduation-snap-invalid`;
  await resetMockState(request, namespace);
  await setMockSession(context, { role: "president", namespace });

  await page.goto("/dashboard/settings/graduation-snap", {
    waitUntil: "domcontentloaded",
  });
  await page.getByLabel("신청 링크").fill("forms.gle/abc");
  await page.getByTestId("graduation-snap-save").click();

  await expect(
    page.getByText("신청 링크은(는) http:// 또는 https:// 로 시작하는 주소여야 합니다."),
  ).toBeVisible();
  const { graduationSnap } = await getMockState(request, namespace);
  expect(graduationSnap.applyUrl).toBe(DEFAULT_GRADUATION_SNAP.applyUrl);
});

test("다른 관리자가 먼저 저장했으면 덮어쓰지 않고 알려 주며, 고친 내용은 그대로 둔다", async ({
  page,
  context,
  request,
}, testInfo) => {
  const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-graduation-snap-conflict`;
  await resetMockState(request, namespace);
  await setMockSession(context, { role: "president", namespace });

  await page.goto("/dashboard/settings/graduation-snap", {
    waitUntil: "domcontentloaded",
  });
  const titleInput = page.getByLabel("페이지 제목");
  await titleInput.fill("내가 고친 제목");

  // 편집기를 연 뒤 다른 관리자가 먼저 저장한다(모의 API 를 바로 부른다).
  const before = await getMockState(request, namespace);
  const otherSave = await request.patch(`${MOCK_API_BASE_URL}/api/graduation-snap`, {
    headers: { "x-mock-role": "president", "x-mock-worker": namespace },
    data: {
      expectedVersion: before.graduationSnap.version,
      title: "다른 관리자가 바꾼 제목",
    },
  });
  expect(otherSave.ok()).toBe(true);

  await page.getByTestId("graduation-snap-save").click();

  await expect(
    page.getByText("다른 관리자가 먼저 저장했습니다. 새로고침한 뒤 다시 저장해 주세요."),
  ).toBeVisible();
  await expect(titleInput).toHaveValue("내가 고친 제목");
  const { graduationSnap } = await getMockState(request, namespace);
  expect(graduationSnap.title).toBe("다른 관리자가 바꾼 제목");
  expect(graduationSnap.version).toBe(before.graduationSnap.version + 1);
});

test(
  "홈 첫 화면을 졸업스냅, 졸업스냅 + 전시로 직접 고르고 다시 최근 전시로 되돌린다",
  { tag: PUBLIC_CACHE_WRITE },
  async ({ page, context, request }, testInfo) => {
    const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-home-hero`;
    await resetMockState(request, namespace);
    await setMockSession(context, { role: "president", namespace });
    const before = await getMockState(request, namespace);

    await page.goto("/dashboard/settings/site", { waitUntil: "domcontentloaded" });
    const hero = page.getByTestId("home-hero-settings");
    await expect(page.getByTestId("home-hero-type-latest-exhibition")).toBeChecked();

    await page.getByTestId("home-hero-type-custom").check();
    const add = page.getByTestId("home-hero-item-add");
    await add.selectOption("graduation_snap");
    await page.getByTestId("home-hero-save").click();
    await expect(hero.getByText("홈 첫 화면 설정을 저장했습니다.")).toBeVisible();
    let state = await getMockState(request, namespace);
    expect(state.siteSettings.homeHeroType).toBe("custom");
    expect(state.siteSettings.homeHeroTargetId).toBeNull();
    expect(state.siteSettings.homeHeroItems).toEqual([{ type: "graduation_snap" }]);

    // 전시 묶음에는 공개 전시 목록이 최근 것부터 제목과 날짜로 나온다. 대상은 UUID 여야 해서
    // 모의 API 의 exh-1 대신 히어로용 전시(UUID)를 고른다.
    await expect(add.locator("option").nth(1)).toHaveText("정기 사진전 · 2025.08.10");
    await expect(
      add.locator(
        `optgroup[label="전시"] option[value="exhibition:${HERO_EXHIBITION_ID}"]`,
      ),
    ).toHaveText("가을 소전시 · 2024.11.05");
    await add.selectOption(`exhibition:${HERO_EXHIBITION_ID}`);
    await page.getByTestId("home-hero-save").click();
    await expect(hero.getByText("홈 첫 화면 설정을 저장했습니다.")).toBeVisible();
    state = await getMockState(request, namespace);
    expect(state.siteSettings.homeHeroType).toBe("custom");
    expect(state.siteSettings.homeHeroTargetId).toBeNull();
    expect(state.siteSettings.homeHeroExhibitionIds).toEqual([]);
    expect(state.siteSettings.homeHeroItems).toEqual([
      { type: "graduation_snap" },
      { type: "exhibition", id: HERO_EXHIBITION_ID },
    ]);

    await page.getByTestId("home-hero-type-latest-exhibition").check();
    await expect(page.getByTestId("home-hero-items")).toHaveCount(0);
    await page.getByTestId("home-hero-save").click();
    await expect(hero.getByText("홈 첫 화면 설정을 저장했습니다.")).toBeVisible();

    state = await getMockState(request, namespace);
    expect(state.siteSettings.homeHeroType).toBe("latest_exhibition");
    expect(state.siteSettings.homeHeroTargetId).toBeNull();
    expect(state.siteSettings.homeHeroExhibitionIds).toEqual([]);
    expect(state.siteSettings.homeHeroItems).toEqual([]);
    // 기본 설정 칸은 건드리지 않는다
    expect({ ...state.siteSettings, homeHeroType: null, homeHeroTargetId: null }).toEqual(
      {
        ...before.siteSettings,
        homeHeroType: null,
        homeHeroTargetId: null,
      },
    );
  },
);

/*
  저장한 내용이 공개 안내 페이지에 바로 보이는지. 공개 읽기는 모의 API 의 기본 상태(namespace
  "default")를 보므로 이 테스트만 기본 상태를 고치고, 끝나면 대시보드로 원래 값을 다시 저장한다
  (모의 API 를 직접 되돌리면 공개 페이지의 캐시는 그대로다).
*/
test(
  "대시보드에서 저장한 인사말이 공개 안내 페이지에 바로 보이고, 원래 값으로 되돌린다",
  {
    tag: PUBLIC_CACHE_WRITE,
  },
  async ({ page, context, request }) => {
    await setMockSession(context, { role: "president", namespace: "default" });
    const original = (await getMockState(request, "default")).graduationSnap.intro;
    const changed = `E2E 인사말 ${Date.now()}`;

    const saveIntro = async (intro: string) => {
      await page.goto("/dashboard/settings/graduation-snap", {
        waitUntil: "domcontentloaded",
      });
      await page.getByLabel("인사말").fill(intro);
      await page.getByTestId("graduation-snap-save").click();
      await expect(page.getByText("졸업스냅 내용을 저장했습니다")).toBeVisible();
    };

    // 공개 페이지를 먼저 한 번 열어 캐시가 찬 상태에서 저장한다.
    await page.goto("/about/graduation-snap", { waitUntil: "domcontentloaded" });
    const publicPage = page.getByTestId("about-graduation-snap-page");
    await expect(publicPage).toBeVisible();
    await expect(publicPage).not.toContainText(changed);

    await saveIntro(changed);
    try {
      await page.goto("/about/graduation-snap", { waitUntil: "domcontentloaded" });
      await expect(publicPage).toContainText(changed);
    } finally {
      await saveIntro(original);
    }

    expect((await getMockState(request, "default")).graduationSnap.intro).toBe(original);
    await page.goto("/about/graduation-snap", { waitUntil: "domcontentloaded" });
    await expect(publicPage).not.toContainText(changed);
  },
);
