import type { Locator, Page } from "@playwright/test";

/**
 * 클라이언트 하이드레이션이 끝날 때까지 기다린다.
 *
 * vinext 는 엔트리 스크립트가 실행된 뒤 RSC 페이로드에서 클라이언트 컴포넌트 청크를 찾아 내려받고,
 * 화면에 보이는 링크마다 대상 페이지를 미리 렌더해 받는다. 그래서 서버가 그린 화면이 보이고 나서
 * 하이드레이션이 끝나기까지 Next 보다 늦고, e2e 처럼 한 로컬 서버에 요청이 몰리면 더 늦어진다.
 * 그 사이의 클릭은 React 가 받지 못하므로, 화면이 보이자마자 누르는 테스트는 먼저 이 함수를 부른다.
 *
 * `target` 을 주면 그 요소가 React 에 붙을 때까지 기다린다. 루트가 하이드레이션돼도(`__NEXT_HYDRATED`)
 * Suspense 안쪽은 청크가 올 때까지 남아 있을 수 있다.
 */
export const waitForHydration = async (page: Page, target?: Locator): Promise<void> => {
  await page.waitForFunction(
    () => (window as unknown as { __NEXT_HYDRATED?: boolean }).__NEXT_HYDRATED === true,
  );
  if (target) {
    await target.evaluate(
      (element) =>
        new Promise<void>((resolve) => {
          const check = () => {
            if (Object.keys(element).some((key) => key.startsWith("__reactProps"))) {
              resolve();
            } else {
              setTimeout(check, 50);
            }
          };
          check();
        }),
    );
  }
};
