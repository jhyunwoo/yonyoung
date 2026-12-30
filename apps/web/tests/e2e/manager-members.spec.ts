import { expect, test } from "@playwright/test";

import { PUBLIC_CACHE_WRITE } from "./support/public-cache-write";
import { setMockSession } from "./support/session";
import { resetMockState } from "./support/state-assert";

/*
  부장은 모든 기수의 멤버를 관리하지만 다른 부장, 회장단, 본인은 고치지 못한다.
  규칙을 지키는 것은 API이고(apps/api 테스트), 여기서는 누를 수 있는 것과 저장이 이어지는지 본다.
*/
test.describe("부장의 전체 멤버 관리", () => {
  // 멤버를 저장하면 공개 작가 캐시를 버리므로 따로 돈다(support/public-cache-write.ts).
  test(
    "부원의 역할을 바꾸고, 고칠 수 없는 멤버에는 버튼이 없다",
    { tag: PUBLIC_CACHE_WRITE },
    async ({ page, context, request }, testInfo) => {
      const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-manager-members`;
      await resetMockState(request, namespace);
      await setMockSession(context, { role: "manager", namespace });

      await page.goto("/dashboard/settings/members");
      await expect(page.getByTestId("settings-members-grid")).toBeVisible();
      await expect(page.getByTestId("settings-members-select-user-member")).toBeVisible();
      for (const id of ["user-president", "user-manager"]) {
        await expect(page.getByTestId(`settings-members-open-${id}`)).toBeVisible();
        await expect(page.getByTestId(`settings-members-select-${id}`)).toHaveCount(0);
      }

      await page.goto("/dashboard/settings/members/user-president");
      await expect(page.getByText("전체 멤버 상세")).toBeVisible();
      await expect(page.getByTestId("settings-member-detail-edit-toggle")).toHaveCount(0);

      await page.goto("/dashboard/settings/members/user-member");
      const edit = page.getByTestId("settings-member-detail-edit-toggle");
      const role = page.getByRole("combobox", { name: "역할" });
      await expect(async () => {
        await edit.click({ timeout: 1000 });
        await expect(role).toBeVisible({ timeout: 1000 });
      }).toPass();
      await expect(role.getByRole("option")).toHaveText([
        "부장",
        "신입회원",
        "준회원",
        "정회원",
        "미승인",
      ]);
      await role.selectOption({ label: "준회원" });
      await page.getByTestId("member-edit-submit").click();
      await expect(edit).toBeVisible();

      await page.reload();
      await expect(page.getByText("준회원", { exact: true })).toBeVisible();
    },
  );

  test("부원은 전체 멤버를 열 수 없다", async ({ page, context, request }, testInfo) => {
    const namespace = `${testInfo.project.name}-w${testInfo.parallelIndex}-member-members`;
    await resetMockState(request, namespace);
    await setMockSession(context, { role: "member", namespace });

    await page.goto("/dashboard/settings/members");
    await expect(page.getByTestId("dashboard-forbidden-page")).toBeVisible();
  });
});
