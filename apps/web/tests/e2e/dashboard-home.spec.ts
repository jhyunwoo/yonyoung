import { expect, test } from "@playwright/test";

import { setMockSession } from "./support/session";
import { resetMockState } from "./support/state-assert";

/*
  대시보드 홈은 역할에 따라 보이는 것과 연결되는 곳이 다르다. 올리기 버튼은 부장 이상, 설정 화면
  연결은 회장단만이다. 모의 데이터의 일정은 모두 지난 날짜라 진행 중인 모집을 직접 넣는다.
*/
const MOCK_API_BASE_URL = "http://127.0.0.1:4010";
const DAY_MS = 24 * 60 * 60 * 1000;

const ROLE_CASES = [
  {
    role: "president",
    recruitingHref: "/dashboard/settings/recruiting",
    // 기수가 여럿이라 먼저 고른다.
    createActivity: "choose",
    showsStorage: true,
  },
  {
    role: "manager",
    recruitingHref: "/about/recruiting",
    createActivity: "direct",
    showsStorage: true,
  },
  {
    role: "member",
    recruitingHref: "/about/recruiting",
    createActivity: "none",
    showsStorage: false,
  },
] as const;

test.describe("대시보드 홈", () => {
  for (const { role, recruitingHref, createActivity, showsStorage } of ROLE_CASES) {
    test(`${role} 역할에 맞는 일정·최근 글·올리기를 보여 준다`, async ({
      page,
      context,
      request,
    }, testInfo) => {
      const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-home-${role}`;
      await resetMockState(request, namespace);
      const response = await request.patch(
        `${MOCK_API_BASE_URL}/api/recruiting-plan/current`,
        {
          headers: { "x-mock-worker": namespace, "x-mock-role": "president" },
          data: {
            recruitmentStartAt: Date.now() - DAY_MS,
            recruitmentEndAt: Date.now() + 10 * DAY_MS,
          },
        },
      );
      expect(response.ok()).toBe(true);
      await setMockSession(context, { role, namespace });

      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });

      const schedule = page.getByTestId("dashboard-schedule");
      const recruiting = schedule.getByRole("link", { name: /신입 모집/ });
      await expect(recruiting).toHaveAttribute("href", recruitingHref);
      await expect(recruiting).toContainText("10일 남음");

      await expect(
        page.getByTestId("dashboard-recent-posts").getByRole("listitem").first(),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: /오늘 방문/ })).toHaveAttribute(
        "href",
        "/dashboard/stats",
      );
      await expect(page.getByTestId("r2-usage-meter")).toHaveCount(showsStorage ? 1 : 0);

      const toggle = page.getByTestId("dashboard-create-activity-toggle");
      const directLink = page.getByRole("link", { name: "활동 올리기" });
      if (createActivity === "none") {
        await expect(toggle).toHaveCount(0);
        await expect(directLink).toHaveCount(0);
        return;
      }
      if (createActivity === "choose") {
        // 하이드레이션 전의 클릭은 사라지므로 열릴 때까지 다시 누른다.
        const menu = page.getByRole("list", { name: "활동 올리기: 기수 선택" });
        await expect(async () => {
          if (!(await menu.isVisible())) {
            await toggle.click();
          }
          await expect(menu).toBeVisible({ timeout: 1_000 });
        }).toPass();
        await menu.getByRole("link").first().click();
      } else {
        await directLink.click();
      }

      await expect(page).toHaveURL(
        new RegExp(`/dashboard/${encodeURIComponent("59기")}/activities/new$`),
      );
    });
  }
});
