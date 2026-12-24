import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { setMockSession } from "./support/session";
import { waitForHydration } from "./support/hydration";
import { assertNoHorizontalOverflow } from "./support/overflow-check";

// 모의 서버는 네임스페이스별 상태를 프로세스 안에 유지한다. 재시도와 반복 실행이
// 앞선 시도의 해제 결과를 보지 않도록 시도마다 새 네임스페이스를 쓴다.
const uniqueNamespace = (prefix: string) =>
  `${prefix}-${test.info().project.name}-${test.info().retry}-${randomUUID().slice(0, 8)}`;

test.describe("AI 연결", () => {
  test("부원은 안내 페이지에서 읽기 작업과 연결을 본다", async ({ context, page }) => {
    await setMockSession(context, { role: "member", namespace: "mcp-member" });
    await page.goto("/dashboard/mcp");

    await expect(
      page.getByRole("heading", { name: "Claude·ChatGPT에서 대시보드 쓰기" }),
    ).toBeVisible();
    await expect(
      page.locator("code", { hasText: "https://api.yonyoung.example/mcp" }),
    ).toBeVisible();
    await expect(page.getByText("활동 목록", { exact: true })).toBeVisible();
    await expect(page.getByText("활동 삭제", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Claude", { exact: true })).toBeVisible();
  });

  test("연결 해제를 확인하면 목록에서 사라진다", async ({ context, page }) => {
    await setMockSession(context, {
      role: "manager",
      namespace: uniqueNamespace("mcp-revoke"),
    });
    await page.goto("/dashboard/mcp");

    await waitForHydration(page, page.getByRole("button", { name: "연결 해제" }));
    await page.getByRole("button", { name: "연결 해제" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "연결 해제" }).click();
    await expect(page.getByText("연결된 앱이 없습니다")).toBeVisible();
  });

  test("부원이 앱을 삭제하면 목록에서 사라진다", async ({ context, page }) => {
    await setMockSession(context, {
      role: "member",
      namespace: uniqueNamespace("mcp-app-delete"),
    });
    await page.goto("/dashboard/mcp");

    const deleteButton = page.getByRole("button", { name: "앱 삭제" });
    await waitForHydration(page, deleteButton);
    await deleteButton.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("커넥터를 지우고 새로 추가해야");
    await dialog.getByRole("button", { name: "앱 삭제" }).click();
    await expect(page.getByText("Claude 앱을 삭제했습니다")).toBeVisible();
    await expect(page.getByText("연결된 앱이 없습니다")).toBeVisible();
  });

  test("다른 부원도 쓰는 앱을 삭제하면 내 연결만 해제했다고 알린다", async ({
    context,
    page,
  }) => {
    await setMockSession(context, {
      role: "member",
      namespace: uniqueNamespace("mcp-shared"),
    });
    await page.goto("/dashboard/mcp");

    const deleteButton = page.getByRole("button", { name: "앱 삭제" });
    await waitForHydration(page, deleteButton);
    await deleteButton.click();
    await page.getByRole("dialog").getByRole("button", { name: "앱 삭제" }).click();
    await expect(
      page.getByText("다른 부원도 쓰고 있어 내 연결만 해제했습니다"),
    ).toBeVisible();
    await expect(page.getByText("연결된 앱이 없습니다")).toBeVisible();
  });

  test("부회장도 등록된 앱을 보고 지운다", async ({ context, page }) => {
    await setMockSession(context, {
      role: "vice_president",
      namespace: uniqueNamespace("mcp-clients"),
    });
    await page.goto("/dashboard/mcp");

    const card = page.locator("section").filter({
      has: page.getByRole("heading", { name: "등록된 앱", exact: true }),
    });
    const used = card.getByRole("listitem").filter({ hasText: "claude.ai" });
    const unused = card.getByRole("listitem").filter({ hasText: "evil.example" });
    await expect(used).toContainText("연결된 부원 1명");
    await expect(used).toContainText("마지막 인증 2030년 1월 2일");
    await expect(unused).toContainText("등록 2030년 1월 1일");
    await expect(unused).toContainText("연결된 부원 0명");
    await expect(unused).toContainText("인증 기록 없음");

    const dialog = page.getByRole("dialog");
    await waitForHydration(page, unused.getByRole("button", { name: "삭제" }));
    await unused.getByRole("button", { name: "삭제" }).click();
    await expect(dialog).not.toContainText("부원 0명");
    await dialog.getByRole("button", { name: "삭제" }).click();
    await expect(unused).toHaveCount(0);

    await used.getByRole("button", { name: "삭제" }).click();
    await expect(dialog).toContainText("부원 1명");
    await dialog.getByRole("button", { name: "삭제" }).click();
    await expect(page.getByText("등록된 앱이 없습니다")).toBeVisible();
    // 회장 자신이 연결한 앱이면 위쪽 "연결된 앱"에서도 사라진다.
    await expect(page.getByText("연결된 앱이 없습니다")).toBeVisible();
  });

  test("삭제한 뒤 새 목록이 올 때까지 두 카드의 버튼을 막는다", async ({
    context,
    page,
  }) => {
    await setMockSession(context, {
      role: "president",
      namespace: uniqueNamespace("mcp-refresh"),
    });
    await page.goto("/dashboard/mcp");

    const buttons = page.getByRole("button", { name: /^(연결 해제|앱 삭제|삭제)$/ });
    await waitForHydration(page, buttons.first());
    await expect(buttons).toHaveCount(4);

    // 다시 읽는 페이지 응답만 붙잡아 둔다. 서버 액션은 POST라 그대로 지나간다.
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/dashboard/mcp**", async (route) => {
      if (route.request().method() === "GET") {
        await released;
      }
      await route.continue();
    });

    await buttons.last().click();
    await page.getByRole("dialog").getByRole("button", { name: "삭제" }).click();
    await expect(page.getByText("Claude 등록을 삭제했습니다")).toBeVisible();
    await expect(buttons).toHaveCount(4);
    for (const button of await buttons.all()) {
      await expect(button).toBeDisabled();
    }

    release();
    await expect(buttons).toHaveCount(3);
    for (const button of await buttons.all()) {
      await expect(button).toBeEnabled();
    }
  });

  test("이미 지워진 앱을 지우면 알리고 목록을 다시 읽는다", async ({ context, page }) => {
    await setMockSession(context, {
      role: "president",
      namespace: uniqueNamespace("mcp-stale"),
    });
    await page.goto("/dashboard/mcp");
    const deleteButtons = page.getByRole("button", { name: "삭제", exact: true });
    await waitForHydration(page, deleteButtons.first());
    await expect(deleteButtons).toHaveCount(2);

    // 다른 창에서 먼저 지운 상황. 세션 쿠키가 같아 모의 API의 같은 상태를 고친다.
    const removed = await context.request.delete(
      "http://127.0.0.1:4010/api/mcp/clients/unused-client",
    );
    expect(removed.status()).toBe(204);

    await deleteButtons.last().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "삭제", exact: true })
      .click();
    await expect(page.getByText("등록을 삭제하지 못했습니다")).toBeVisible();
    await expect(deleteButtons).toHaveCount(1);
  });

  test("회장·부회장이 아니면 등록된 앱을 요청하지도 보여주지도 않는다", async ({
    context,
    page,
    request,
  }) => {
    const namespace = uniqueNamespace("mcp-not-leadership");
    await setMockSession(context, { role: "manager", namespace });
    await page.goto("/dashboard/mcp");

    await expect(page.getByRole("heading", { name: "연결된 앱" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "등록된 앱", exact: true }),
    ).toHaveCount(0);
    const upstream = await request.get(
      `http://127.0.0.1:4010/__test/upstream-requests?namespace=${namespace}`,
    );
    const { counts } = (await upstream.json()) as { counts: Record<string, number> };
    expect(counts["GET /api/mcp/connections"]).toBeGreaterThan(0);
    expect(counts["GET /api/mcp/clients"]).toBeUndefined();
  });

  test("동의 화면은 앱 이름과 역할을 보여준다", async ({ context, page }) => {
    await setMockSession(context, { role: "manager", namespace: "mcp-consent" });
    await page.goto(
      "/auth/mcp-consent?client_id=claude-client&scope=openid+mcp&exp=1&sig=abc",
    );

    await expect(page.getByRole("heading", { name: "Claude 연결" })).toBeVisible();
    await expect(page.getByText("부장 권한으로")).toBeVisible();
    await expect(page.getByText("허용하면 claude.ai(으)로 돌아갑니다.")).toBeVisible();
    await expect(page.getByRole("button", { name: "허용" })).toBeEnabled();
  });

  test("승인 대기 사용자는 허용할 수 없다", async ({ context, page }) => {
    await setMockSession(context, { role: "unverified", namespace: "mcp-pending" });
    await page.goto(
      "/auth/mcp-consent?client_id=claude-client&scope=openid+mcp&exp=1&sig=abc",
    );

    await expect(page.getByText("관리자 승인 대기 중")).toBeVisible();
    // 처음 1초는 누구에게나 막혀 있으므로, 그 시간이 지난 뒤에도 막혀 있는지 본다.
    await page.waitForTimeout(1_500);
    await expect(page.getByRole("button", { name: "허용" })).toBeDisabled();
  });

  test("휴대폰 너비에서 가로 스크롤이 없다", async ({ context, page }) => {
    await setMockSession(context, {
      role: "member",
      namespace: uniqueNamespace("mcp-mobile"),
    });
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/dashboard/mcp");
    await expect(
      page.locator("code", { hasText: "deliberately/long/path" }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("회장의 등록된 앱도 휴대폰 너비에서 가로 스크롤이 없다", async ({
    context,
    page,
  }) => {
    await setMockSession(context, {
      role: "president",
      namespace: uniqueNamespace("mcp-mobile"),
    });
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/dashboard/mcp");
    await expect(page.getByText("인증 기록 없음")).toBeVisible();
    await expect(page.getByRole("button", { name: "앱 삭제" })).toBeVisible();
    await assertNoHorizontalOverflow(page, "회장 AI 연결 375px");
  });

  test("로그아웃 상태로 연 대시보드 주소는 로그인 뒤 다시 열린다", async ({
    context,
    page,
  }) => {
    await setMockSession(context, { role: "guest" });
    await page.goto("/dashboard/mcp");
    await expect(page).toHaveURL(/\/auth\/sign-in\?next=%2Fdashboard%2Fmcp$/);

    // Google에서 돌아오면 같은 로그인 주소가 세션과 함께 다시 열린다.
    const signInUrl = page.url();
    await setMockSession(context, { role: "manager", namespace: "mcp-login-return" });
    await page.goto(signInUrl);
    await expect(page).toHaveURL(/\/dashboard\/mcp$/);
  });

  test("Claude가 연 인가 주소는 로그인 화면으로 이동하고, 로그인 요청에 서명된 쿼리를 싣는다", async ({
    context,
    page,
  }) => {
    await setMockSession(context, { role: "guest" });
    await page.goto(
      "/api/auth/oauth2/authorize?response_type=code&client_id=claude-client&state=s1",
    );
    await expect(page).toHaveURL(
      /\/auth\/sign-in\?.*client_id=claude-client.*sig=mock-sig/,
    );

    await page.route("https://accounts.google.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "google" }),
    );
    const signInRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/auth/sign-in/social"),
    );
    await waitForHydration(page, page.getByTestId("auth-signin-google-submit"));
    await page.getByTestId("auth-signin-google-submit").click();
    const body = (await signInRequest).postDataJSON() as { oauth_query?: string };
    const oauthQuery = new URLSearchParams(body.oauth_query);
    expect(oauthQuery.get("client_id")).toBe("claude-client");
    expect(oauthQuery.get("state")).toBe("s1");
    expect(oauthQuery.get("sig")).toBe("mock-sig");
  });

  test("로그인 뒤 외부 주소로는 보내지 않는다", async ({ context, page }) => {
    await setMockSession(context, { role: "manager", namespace: "mcp-login-return" });
    await page.goto("/auth/sign-in?next=https%3A%2F%2Fevil.example%2Fdashboard");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
