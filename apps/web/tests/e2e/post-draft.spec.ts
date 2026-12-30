import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
  type TestInfo,
} from "@playwright/test";

import type { MockRole } from "./mock-api/contracts";
import { waitForHydration } from "./support/hydration";
import { PUBLIC_CACHE_WRITE } from "./support/public-cache-write";
import { setMockSession } from "./support/session";
import { getMockState, resetMockState } from "./support/state-assert";
import { pngFile, routeUploadsToSameOrigin } from "./support/uploads";

/*
  활동·전시 글 임시 저장. 단위 테스트(jsdom)에는 IndexedDB 도, 떠난 화면을 상태째 보관하는
  라우터(cacheComponents 의 Activity)도 없어서 실제 저장과 복원, 되돌아오기는 여기서만 확인한다.
*/

const GENERATION_PATH = `/dashboard/${encodeURIComponent("59기")}`;
const ACTIVITY_NEW = `${GENERATION_PATH}/activities/new`;
const ACTIVITY_EDIT = `${GENERATION_PATH}/activities/act-1/edit`;
const MOCK_ACTIVITY_URL = "http://127.0.0.1:4010/api/activities/act-1";

const start = async (
  { page, context, request }: PageFixtures,
  testInfo: TestInfo,
  key: string,
) => {
  const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-draft-${key}`;
  await resetMockState(request, namespace);
  await setMockSession(context, { role: "president", namespace });
  await countStoreWrites(page);
  return namespace;
};
type PageFixtures = { page: Page; context: BrowserContext; request: APIRequestContext };

/** IndexedDB 에 쓴 횟수를 object store 별로 센다. 새로고침하면 0부터 다시 센다. */
const countStoreWrites = (page: Page) =>
  page.addInitScript(() => {
    const writes: Record<string, number> = { drafts: 0, photos: 0 };
    Object.assign(window, { __draftWrites: writes });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      writes[this.name] = (writes[this.name] ?? 0) + 1;
      return put.apply(this, args);
    };
  });
const readStoreWrites = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __draftWrites: { drafts: number; photos: number } })
        .__draftWrites,
  );

/** 브라우저에 남은 글과 사진 수. 앱이 저장소를 한 번 연 뒤에만 부른다. */
const countStored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ drafts: number; photos: number }>((resolve, reject) => {
        const open = indexedDB.open("yonyoung-post-drafts");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const transaction = open.result.transaction(["drafts", "photos"]);
          const drafts = transaction.objectStore("drafts").count();
          const photos = transaction.objectStore("photos").count();
          transaction.oncomplete = () => {
            open.result.close();
            resolve({ drafts: drafts.result, photos: photos.result });
          };
        };
      }),
  );

const openForm = async (page: Page, path: string) => {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  // 에디터는 클라이언트에서만 뜨므로, 보이면 하이드레이션이 끝난 것이다.
  await expect(editor(page)).toBeVisible({ timeout: 20_000 });
};
/**
 * 떠난 뒤에도 라우터가 상태째 보관하는 폼을 연다. 라우터는 미리 읽기가 끝난 링크로 연 화면은
 * 떠날 때 버리는 일이 많아서, 보관된 폼으로 돌아오는 경우를 늘 확인하려면 미리 읽기를 막아야 한다.
 */
const openKeptForm = async (page: Page, fromPath: string, linkName: string) => {
  await page.route(/[?&]_rsc=/, (route) =>
    route.request().headers()["next-router-prefetch"] ? route.abort() : route.fallback(),
  );
  await page.goto(fromPath, { waitUntil: "domcontentloaded" });
  const link = page.getByRole("link", { name: linkName, exact: true });
  await waitForHydration(page, link);
  await link.click();
  await expect(editor(page)).toBeVisible({ timeout: 20_000 });
  await form(page).evaluate((element) => element.setAttribute("data-e2e-kept", ""));
};
/** 새로 만든 폼이 아니라 떠날 때의 그 폼이 다시 보이는지 확인한다. */
const expectKeptForm = (page: Page) =>
  expect(form(page)).toHaveAttribute("data-e2e-kept", "");
const form = (page: Page) => page.locator("form:visible").filter({ has: editor(page) });
const editor = (page: Page) => page.locator(".ProseMirror:visible");
const activityTitle = (page: Page) => page.getByPlaceholder("예: 60기 정기 촬영 워크숍");
const editTitle = (page: Page) => page.getByLabel("활동 제목");
const savedStatus = (page: Page) => page.getByText(/^\d{2}:\d{2}에 임시 저장됨$/);
const notice = (page: Page) => page.getByText("작성하던 내용이 있습니다");
const detailImageIds = (page: Page) =>
  page
    .locator('[data-testid^="sortable-image-remove-"]')
    .evaluateAll((buttons) =>
      buttons.map((button) =>
        button.getAttribute("data-testid")!.replace("sortable-image-remove-", ""),
      ),
    );

/** 읽기가 끝나야 안내가 뜨므로, 없다고 하기 전에 자동 저장 간격보다 조금 더 기다린다. */
const expectNoNotice = async (page: Page) => {
  await page.waitForTimeout(1_500);
  await expect(notice(page)).toHaveCount(0);
};

const writeActivity = async (page: Page, title: string) => {
  await activityTitle(page).fill(title);
  await editor(page).click();
  await page.keyboard.type("임시 저장 본문");
  const dateInputs = page.locator('input[type="date"]:visible');
  await dateInputs.nth(0).fill("2030-03-01");
  await dateInputs.nth(1).fill("2030-03-02");
  const fileInputs = page.locator('form input[type="file"]');
  await fileInputs.nth(0).setInputFiles(pngFile("cover.png"));
  await fileInputs.nth(1).setInputFiles([pngFile("d1.png"), pngFile("d2.png")]);
};

test("새로고침한 뒤 이어서 쓰면 글과 사진이 돌아온다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "restore");
  await openForm(page, ACTIVITY_NEW);
  await writeActivity(page, "쓰던 활동");
  await expect(savedStatus(page)).toBeVisible();
  await expect.poll(() => countStored(page)).toEqual({ drafts: 1, photos: 3 });

  // 글만 고치면 사진은 다시 쓰지 않는다.
  const before = await readStoreWrites(page);
  await activityTitle(page).fill("쓰던 활동 2");
  await expect
    .poll(async () => (await readStoreWrites(page)).drafts)
    .toBeGreaterThan(before.drafts);
  expect((await readStoreWrites(page)).photos).toBe(3);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(notice(page)).toContainText(/\(\d+월 \d+일 \d{2}:\d{2}\)/);
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await expect(activityTitle(page)).toBeDisabled();
  await expect(page.getByTestId("activity-create-cover-select")).toBeDisabled();
  await expect(page.getByTestId("activity-create-submit")).toBeDisabled();

  await page.getByTestId("post-draft-restore").click();
  await expect(notice(page)).toHaveCount(0);
  await expect(activityTitle(page)).toBeEnabled();
  await expect(activityTitle(page)).toHaveValue("쓰던 활동 2");
  await expect(editor(page)).toHaveText("임시 저장 본문");
  const dateInputs = page.locator('input[type="date"]:visible');
  await expect(dateInputs.nth(0)).toHaveValue("2030-03-01");
  await expect(dateInputs.nth(1)).toHaveValue("2030-03-02");
  await expect(page.getByText("선택됨: cover.png")).toBeVisible();
  await expect(page.getByText("d1.png")).toBeVisible();
  await expect(page.getByText("d2.png")).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByAltText("대표 이미지 미리보기")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(page.getByTestId("activity-create-submit")).toBeEnabled();

  // 저장소에서 꺼낸 사진도 같은 사진으로 알아보고 다시 쓰지 않는다.
  await activityTitle(page).fill("이어 쓴 활동");
  await expect(savedStatus(page)).toBeVisible();
  expect((await readStoreWrites(page)).photos).toBe(0);
  expect(await countStored(page)).toEqual({ drafts: 1, photos: 3 });
});

test("입력하자마자 새로고침해도 마지막 글이 남는다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "instant-reload");
  await openForm(page, ACTIVITY_NEW);
  // 폼이 이전 내용을 다 읽어야 자동 저장이 켜진다.
  await activityTitle(page).fill("첫 입력");
  await expect(savedStatus(page)).toBeVisible();
  await activityTitle(page).fill("새로고침 직전 글");
  await page.reload({ waitUntil: "domcontentloaded" });

  await page.getByTestId("post-draft-restore").click();
  await expect(activityTitle(page)).toHaveValue("새로고침 직전 글");
});

test("브라우저가 저장소 연결을 끊어도 다시 연결해 저장한다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "reconnect");
  await page.addInitScript(() => {
    const opened: IDBOpenDBRequest[] = [];
    Object.assign(window, { __opened: opened });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args);
      opened.push(request);
      return request;
    };
  });
  await openForm(page, ACTIVITY_NEW);
  await activityTitle(page).fill("끊기기 전 글");
  await expect(savedStatus(page)).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __opened: IDBOpenDBRequest[] }).__opened.forEach((request) =>
      request.result.close(),
    ),
  );

  const before = await readStoreWrites(page);
  await activityTitle(page).fill("끊긴 뒤 글");
  await expect
    .poll(async () => (await readStoreWrites(page)).drafts)
    .toBeGreaterThan(before.drafts);
  await expect(page.getByText("임시 저장하지 못했습니다")).toHaveCount(0);
});

test("올리는 도중에 탭을 떠나도 마지막 글과 사진이 남는다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "leave-uploading");
  await openForm(page, ACTIVITY_NEW);
  // 대표 사진 올리기가 끝나지 않는 상태. 글은 아직 등록되지 않는다.
  await page.route("**/api/activities/presign/cover**", () => {});
  await writeActivity(page, "올리던 활동");
  await page.getByTestId("activity-create-submit").click();
  await expect(page.getByTestId("activity-create-submit")).toBeDisabled();
  await expect.poll(() => countStored(page)).toEqual({ drafts: 1, photos: 3 });
  await page.reload({ waitUntil: "domcontentloaded" });

  await page.getByTestId("post-draft-restore").click();
  await expect(activityTitle(page)).toHaveValue("올리던 활동");
  await expect(page.getByText("선택됨: cover.png")).toBeVisible();
});

test("전시는 장소와 주소까지 돌아온다", async ({ page, context, request }, testInfo) => {
  await start({ page, context, request }, testInfo, "exhibition");
  await openForm(page, `${GENERATION_PATH}/exhibitions/new`);
  await page.getByPlaceholder("예: 연영회 60기 정기전").fill("쓰던 전시");
  await page.getByPlaceholder("예: 서울시립미술관").fill("학생회관");
  await page.getByPlaceholder(/^예: 서울특별시/).fill("서울특별시 서대문구 연세로 50");
  await expect(savedStatus(page)).toBeVisible();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("post-draft-restore").click();
  await expect(page.getByPlaceholder("예: 연영회 60기 정기전")).toHaveValue("쓰던 전시");
  await expect(page.getByPlaceholder("예: 서울시립미술관")).toHaveValue("학생회관");
  await expect(page.getByPlaceholder(/^예: 서울특별시/)).toHaveValue(
    "서울특별시 서대문구 연세로 50",
  );
});

test("버리면 빈 폼으로 시작하고 다시 묻지 않는다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "discard");
  await openForm(page, ACTIVITY_NEW);
  await writeActivity(page, "버릴 활동");
  await expect(savedStatus(page)).toBeVisible();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("post-draft-discard").click();
  await expect(activityTitle(page)).toBeEnabled();
  await expect(activityTitle(page)).toHaveValue("");
  await expect.poll(() => countStored(page)).toEqual({ drafts: 0, photos: 0 });

  await openForm(page, ACTIVITY_NEW);
  await expectNoNotice(page);
});

test("쓰다가 다른 화면에 다녀와도 묻지 않고 이어서 저장한다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "return");
  await openKeptForm(page, `${GENERATION_PATH}/activities`, "활동 추가");
  await activityTitle(page).fill("다녀올 글");
  // 자동 저장을 기다리는 사이에 떠나도 저장된다.
  await page.getByRole("link", { name: "목록으로" }).click();
  await expect(page.getByRole("link", { name: "활동 추가" })).toBeVisible();
  await expect.poll(() => countStored(page)).toEqual({ drafts: 1, photos: 0 });

  await page.getByRole("link", { name: "활동 추가" }).click();
  await expect(activityTitle(page)).toBeVisible();
  await expectKeptForm(page);
  await expect(activityTitle(page)).toHaveValue("다녀올 글");
  await expectNoNotice(page);

  const before = await readStoreWrites(page);
  await activityTitle(page).fill("다녀와서 더 쓴 글");
  await expect
    .poll(async () => (await readStoreWrites(page)).drafts)
    .toBeGreaterThan(before.drafts);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("post-draft-restore").click();
  await expect(activityTitle(page)).toHaveValue("다녀와서 더 쓴 글");
});

test("다른 사용자에게는 보이지 않는다", async ({ page, context, request }, testInfo) => {
  const namespace = await start({ page, context, request }, testInfo, "other-user");
  const openAs = async (role: MockRole) => {
    await setMockSession(context, { role, namespace });
    await openForm(page, ACTIVITY_NEW);
  };
  await openAs("president");
  await activityTitle(page).fill("회장이 쓰던 글");
  await expect(savedStatus(page)).toBeVisible();

  await openAs("vice_president");
  await expectNoNotice(page);
  await expect(activityTitle(page)).toHaveValue("");

  await openAs("president");
  await expect(notice(page)).toBeVisible();
});

test("로그아웃하면 떠나는 폼의 마지막 입력까지 남지 않는다", async ({
  page,
  context,
  request,
  isMobile,
}, testInfo) => {
  const namespace = await start({ page, context, request }, testInfo, "sign-out");
  await page.route("**/api/auth/sign-out", async (route) => {
    await context.clearCookies();
    await route.fulfill({ json: { success: true } });
  });
  await openForm(page, ACTIVITY_NEW);
  await writeActivity(page, "로그아웃 전 글");
  await expect(savedStatus(page)).toBeVisible();
  await expect.poll(() => countStored(page)).toEqual({ drafts: 1, photos: 3 });

  if (isMobile) {
    await page.getByTestId("dashboard-mobile-sidebar-open").click();
  }
  await page.getByTestId("dashboard-profile-menu-toggle").locator("visible=true").click();
  const signOut = page.getByTestId("dashboard-signout-button").locator("visible=true");
  await expect(signOut).toBeVisible();
  // 자동 저장을 기다리는 글자가 있는 채로 로그아웃한다.
  await activityTitle(page).evaluate((input: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
      input,
      "로그아웃 직전 글",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await signOut.click();
  await page.waitForURL("**/auth/sign-in**");
  await page.waitForTimeout(1_500);
  expect(await countStored(page)).toEqual({ drafts: 0, photos: 0 });

  await setMockSession(context, { role: "president", namespace });
  await openForm(page, ACTIVITY_NEW);
  await expectNoNotice(page);
});

test("수정 화면은 그사이 바뀐 글임을 알리고 사진을 지금 글에 맞춘다", async ({
  page,
  context,
  request,
}, testInfo) => {
  const namespace = await start({ page, context, request }, testInfo, "conflict");
  const headers = { "x-mock-worker": namespace, "x-mock-role": "manager" };
  // 에디터가 다시 쓰면 모양이 달라지는 본문. 열기만 해서는 임시 저장되면 안 된다.
  await request.patch(MOCK_ACTIVITY_URL, {
    headers,
    data: { description: "<table><tbody><tr><td>표</td></tr></tbody></table>" },
  });
  await openForm(page, ACTIVITY_EDIT);
  await expectNoNotice(page);
  await expect(savedStatus(page)).toHaveCount(0);
  await openForm(page, ACTIVITY_EDIT);
  await expectNoNotice(page);

  await editTitle(page).fill("내가 고치던 제목");
  await page.getByTestId("sortable-image-remove-act-1-img-3").click();
  await page.locator('form input[type="file"]').nth(1).setInputFiles(pngFile("mine.png"));
  await expect(savedStatus(page)).toBeVisible();

  // 바뀌지 않은 글이면 다시 수정됐다고 하지 않는다.
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByText("그 뒤에 이 글이 다시 수정됐습니다")).toHaveCount(0);

  await request.patch(MOCK_ACTIVITY_URL, { headers, data: { title: "남이 고친 제목" } });
  await request.delete(`${MOCK_ACTIVITY_URL}/images/act-1-img-1`, { headers });
  await request.post(`${MOCK_ACTIVITY_URL}/images/batch`, {
    headers,
    data: [{ imageUrl: "https://images.mock.local/activities/theirs.jpg", sortOrder: 9 }],
  });
  const state = await getMockState(request, namespace);
  const theirs = state.activities
    .find((activity) => activity.id === "act-1")
    ?.detailImages.at(-1)?.id;

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByText("그 뒤에 이 글이 다시 수정됐습니다")).toBeVisible();
  await expect(editTitle(page)).toHaveValue("남이 고친 제목");
  await page.getByTestId("post-draft-restore").click();
  await expect(editTitle(page)).toHaveValue("내가 고치던 제목");
  expect(await detailImageIds(page)).toEqual([
    "act-1-img-2",
    "act-1-img-4",
    "act-1-img-5",
    "act-1-img-6",
    expect.stringMatching(/^new-/),
    theirs,
  ]);
  await expect(page.getByText("mine.png")).toBeVisible();

  // 알림을 보고 이어 썼으므로 다음에는 다시 알리지 않는다.
  await expect(savedStatus(page)).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(notice(page)).toBeVisible();
  await expect(page.getByText("그 뒤에 이 글이 다시 수정됐습니다")).toHaveCount(0);
});

test("수정하다 다녀온 사이 글이 바뀌면 덮기 전에 알린다", async ({
  page,
  context,
  request,
}, testInfo) => {
  const namespace = await start({ page, context, request }, testInfo, "kept-conflict");
  await openKeptForm(page, `${GENERATION_PATH}/activities/act-1`, "수정");
  await editTitle(page).fill("내가 고치던 제목");
  await page.getByRole("link", { name: "상세로" }).click();
  await expect(page.getByRole("link", { name: "수정", exact: true })).toBeVisible();
  await request.patch(MOCK_ACTIVITY_URL, {
    headers: { "x-mock-worker": namespace, "x-mock-role": "manager" },
    data: { title: "남이 고친 제목" },
  });

  await page.getByRole("link", { name: "수정", exact: true }).click();
  await expect(page.getByText("그 뒤에 이 글이 다시 수정됐습니다")).toBeVisible();
  await expectKeptForm(page);
  await expect(editTitle(page)).toHaveValue("남이 고친 제목");
  await page.getByTestId("post-draft-restore").click();
  await expect(editTitle(page)).toHaveValue("내가 고치던 제목");
});

test("브라우저가 저장소를 막으면 알리고 글은 계속 쓴다", async ({
  page,
  context,
  request,
}, testInfo) => {
  await start({ page, context, request }, testInfo, "blocked");
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await openForm(page, ACTIVITY_NEW);
  await expect(page.getByText("임시 저장하지 못했습니다")).toBeVisible();
  await writeActivity(page, "저장소 없이 쓰는 글");
  await expect(page.getByTestId("activity-create-submit")).toBeEnabled();
});

// 저장이 공개 캐시 태그를 버리므로 home-hero 프로젝트에서 따로 돈다(support/public-cache-write.ts).
test.describe("글을 올린 뒤", { tag: PUBLIC_CACHE_WRITE }, () => {
  test("임시 저장이 남지 않고, 작성 화면으로 돌아와 쓰는 새 글은 다시 저장한다", async ({
    page,
    context,
    request,
  }, testInfo) => {
    await start({ page, context, request }, testInfo, "submitted");
    await openKeptForm(page, `${GENERATION_PATH}/activities`, "활동 추가");
    await routeUploadsToSameOrigin(page);
    await writeActivity(page, "올릴 활동");
    await expect(savedStatus(page)).toBeVisible();
    // 자동 저장을 기다리는 글자가 있는 채로 올린다.
    await activityTitle(page).fill("올린 활동");
    await page.getByTestId("activity-create-submit").click();
    await page.waitForURL((url) => /\/activities\/act-[^/]+$/.test(url.pathname));
    await expect(page.getByText("올린 활동", { exact: true })).toBeVisible();
    await page.waitForTimeout(1_500);
    expect(await countStored(page)).toEqual({ drafts: 0, photos: 0 });

    await page.goBack();
    await expect(activityTitle(page)).toBeVisible();
    await expectKeptForm(page);
    await expect(activityTitle(page)).toHaveValue("");
    await expect(editor(page)).toHaveText("");
    await expect(page.getByText("아직 파일이 선택되지 않았습니다.")).toBeVisible();
    expect(await detailImageIds(page)).toEqual([]);
    await expectNoNotice(page);

    await activityTitle(page).fill("다음 활동");
    await expect(savedStatus(page)).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("post-draft-restore").click();
    await expect(activityTitle(page)).toHaveValue("다음 활동");
  });

  test("글은 올라가고 세부 사진만 실패해도 작성 임시 저장은 지운다", async ({
    page,
    context,
    request,
  }, testInfo) => {
    await start({ page, context, request }, testInfo, "detail-failed");
    await openForm(page, ACTIVITY_NEW);
    await routeUploadsToSameOrigin(page);
    await page.route("**/api/activities/presign/detail**", (route) =>
      route.fulfill({
        status: 500,
        json: { error: { code: "INTERNAL_ERROR", message: "실패", requestId: "e2e" } },
      }),
    );
    await writeActivity(page, "사진이 실패한 활동");
    await expect(savedStatus(page)).toBeVisible();
    await page.getByTestId("activity-create-submit").click();
    await page.waitForURL((url) => url.pathname.endsWith("/edit"));
    await expect(page.getByText("일부 세부 이미지 업로드에 실패했습니다")).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(await countStored(page)).toEqual({ drafts: 0, photos: 0 });
  });

  test("수정을 저장하면 지우고, 돌아오면 저장한 글로 시작한다", async ({
    page,
    context,
    request,
  }, testInfo) => {
    await start({ page, context, request }, testInfo, "edited");
    await openKeptForm(page, `${GENERATION_PATH}/activities/act-1`, "수정");
    await routeUploadsToSameOrigin(page);
    await editTitle(page).fill("고친 제목");
    await page
      .locator('form input[type="file"]')
      .nth(1)
      .setInputFiles(pngFile("added.png"));
    await expect(savedStatus(page)).toBeVisible();
    await page.getByTestId("activity-edit-submit").click();
    await page.waitForURL((url) => url.pathname.endsWith("/activities/act-1"));
    await expect(page.getByText("고친 제목", { exact: true })).toBeVisible();
    await expect.poll(() => countStored(page)).toEqual({ drafts: 0, photos: 0 });

    await page.goBack();
    await expect(editTitle(page)).toBeVisible();
    await expectKeptForm(page);
    await expect(editTitle(page)).toHaveValue("고친 제목");
    await expectNoNotice(page);
    const ids = await detailImageIds(page);
    expect(ids).toHaveLength(7);
    expect(ids.some((id) => id.startsWith("new-"))).toBe(false);

    // 돌아온 폼의 기준은 방금 저장한 글이다. 새로고침해도 다시 수정됐다고 하지 않는다.
    await editTitle(page).fill("또 고친 제목");
    await expect(savedStatus(page)).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(notice(page)).toBeVisible();
    await expect(page.getByText("그 뒤에 이 글이 다시 수정됐습니다")).toHaveCount(0);
  });
});
