import { expect, test } from "@playwright/test";

import { assertNoHorizontalOverflow } from "./support/overflow-check";
import { routeManifest } from "./support/route-manifest";
import { clearMockSession, setMockSession } from "./support/session";
import { getMockState, resetMockState } from "./support/state-assert";
import { assertReadable, setTheme } from "./support/theme-check";
import {
  readDomButtonTestIds,
  verifyButtonSpec,
  waitForRouteReady,
} from "./support/route-helpers";

const getDeviceSetForProject = (projectName: string): "desktop" | "mobile" =>
  projectName.includes("mobile") ? "mobile" : "desktop";

const createNamespace = (input: {
  projectName: string;
  parallelIndex: number;
  routeId: string;
}): string => [input.projectName, `w${input.parallelIndex}`, input.routeId].join("-");

test.describe.configure({ mode: "parallel" });

test.beforeEach(async ({ context }) => {
  await clearMockSession(context);
});

for (const route of routeManifest) {
  test(`route matrix: ${route.id}`, async ({ page, context, request }, testInfo) => {
    const deviceSet = getDeviceSetForProject(testInfo.project.name);
    test.skip(!route.deviceSet.includes(deviceSet));

    const namespace = createNamespace({
      projectName: testInfo.project.name,
      parallelIndex: testInfo.parallelIndex,
      routeId: route.id,
    });

    await resetMockState(request, namespace);
    await setMockSession(context, {
      role: route.requiredRole,
      profileMode: route.profileMode,
      namespace,
    });

    const response = await page.goto(route.path, {
      waitUntil: "domcontentloaded",
    });

    expect(response).not.toBeNull();
    expect(response!.status()).toBeLessThan(500);

    await waitForRouteReady(page, route);

    for (const mode of route.modeSet) {
      await setTheme(page, mode);
      await assertReadable(page);
      await waitForRouteReady(page, route);
    }

    // 좁은 화면에서 긴 URL·이메일이 레이아웃을 밀어내지 않는지 확인한다.
    await assertNoHorizontalOverflow(page, `${route.id} (${testInfo.project.name})`);

    const domButtons = await readDomButtonTestIds(page);
    const expectedButtonIds = [
      ...new Set(route.buttonSpecs.map((spec) => spec.testId)),
    ].sort();

    if (expectedButtonIds.length > 0) {
      expect(domButtons).toEqual(expectedButtonIds);

      for (const spec of route.buttonSpecs) {
        await verifyButtonSpec(page, spec);
      }
    }

    const state = await getMockState(request, namespace);
    expect(state.users.length).toBeGreaterThan(0);

    await resetMockState(request, namespace);
  });
}

/*
  가장 좁은 휴대폰 폭에서도 가로 스크롤이 없어야 한다. `word-break: keep-all` 때문에
  띄어쓰기 없는 긴 제목(시드의 act-long-title · exh-long-title · linktree-long-name)은
  한 어절이 되어, 제목이 줄바꿈되지 않으면 화면을 밀어낸다.
*/
const NARROW_VIEWPORT_WIDTHS = [320, 390];
const NARROW_OVERFLOW_ROUTE_IDS = [
  "home",
  "archive-records",
  "archive-exhibitions",
  "linktree",
];

for (const route of routeManifest.filter((item) =>
  NARROW_OVERFLOW_ROUTE_IDS.includes(item.id),
)) {
  for (const width of NARROW_VIEWPORT_WIDTHS) {
    test(`narrow overflow: ${route.id} @${width}px`, async ({ page }, testInfo) => {
      test.skip(getDeviceSetForProject(testInfo.project.name) !== "mobile");

      await page.setViewportSize({ width, height: 800 });
      await page.goto(route.path, { waitUntil: "domcontentloaded" });
      await waitForRouteReady(page, route);
      // 글꼴이 바뀌면 글자 폭이 달라지므로 다 받은 뒤에 잰다.
      await page.evaluate(async () => {
        await document.fonts.ready;
      });

      await assertNoHorizontalOverflow(page, `${route.id} @${width}px`);
    });
  }
}
