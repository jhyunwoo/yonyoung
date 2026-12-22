import { gzipSync } from "node:zlib";
import { expect, test, type Page, type Request } from "@playwright/test";

/*
  성능 예산 회귀 테스트.

  숫자를 "좋아 보이는 값"으로 두지 않고, 실제로 회귀를 잡을 수 있는 폭으로 잡는다.
  공개 라우트 초기 JS 예산 230KB 는 vinext 로 옮긴 뒤의 현재값(약 201KB, gzip)에 약 14% 여유를
  둔 것이다(Next 때는 155KB 에 175KB 예산이었다. 차이 약 46KB 는 vinext 클라이언트 런타임이다).
  framer-motion 을 공개 번들에 다시 들이는 것 같은 변경(gzip 약 43KB)은 넘긴다.

  e2e 서버(vite preview)는 응답을 압축하지 않고 운영(Cloudflare)은 압축하므로, 브라우저가 받은
  스크립트를 gzip 으로 다시 압축한 크기로 잰다.
*/

/** 공개 라우트가 첫 화면에서 받아도 되는 스크립트 총량 (압축 후, byte). */
const PUBLIC_INITIAL_JS_BUDGET_BYTES = 230 * 1024;

const PUBLIC_ROUTES = [
  "/",
  "/about",
  "/about/photographers",
  "/about/graduation-snap",
  "/about/graduation-snap/portfolio",
  "/archive/records",
  "/archive/records/act-1",
  "/archive/exhibitions",
  "/archive/exhibitions/exh-1",
  "/linktree",
  "/donate",
];

const readInitialScriptBytes = async (page: Page): Promise<number> => {
  const urls = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.includes("/_next/static/") && name.endsWith(".js")),
  );
  let total = 0;
  for (const url of urls) {
    total += gzipSync(await (await page.request.get(url)).body()).length;
  }
  return total;
};

test("공개 홈의 초기 JS 가 예산 안에 있다", async ({ page }) => {
  await page.goto("/", { waitUntil: "load" });
  await expect(page.getByTestId("public-nav-desktop-archive-submenu")).not.toHaveClass(
    /parent-hovered/,
  );

  const bytes = await readInitialScriptBytes(page);
  expect(bytes).toBeGreaterThan(0);
  // 예산을 조정할 때 실제 값이 로그에 남아야 한다.
  console.log(`[perf] / initial JS = ${(bytes / 1024).toFixed(1)} KB`);
  expect(bytes).toBeLessThan(PUBLIC_INITIAL_JS_BUDGET_BYTES);
});

test("공개 라우트에 콘솔 에러와 런타임 예외가 없다", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(`console: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => {
    problems.push(`pageerror: ${error.message}`);
  });

  for (const route of PUBLIC_ROUTES) {
    await page.goto(route, { waitUntil: "load" });
    await expect(page.getByTestId("public-header")).toBeVisible();
  }

  /*
    이미지 호스트(images.mock.local)는 e2e 에서 존재하지 않으므로 로드 실패 로그는
    걸러낸다. Cloudflare 방문 통계도 테스트 주소(127.0.0.1)에서 보낸 것은 CORS 로 거절하므로
    걸러낸다. 하이드레이션 불일치나 클라이언트 예외를 잡는 것이 목적이다.
  */
  const realProblems = problems.filter(
    (problem) =>
      !problem.includes("images.mock.local") &&
      !problem.includes("https://cloudflareinsights.com/cdn-cgi/rum") &&
      !problem.includes("Failed to load resource") &&
      !problem.includes("ERR_NAME_NOT_RESOLVED"),
  );
  expect(realProblems).toEqual([]);
});

/*
  vinext 는 Partial Prefetching(라우트당 App Shell 하나를 모든 카드가 공유)을 아직 구현하지 않아
  카드마다 대상 페이지를 따로 미리 받는다(cacheComponents 를 꺼도 같다). vinext 가 지원하면 다시 켠다.
*/
test.fixme("아카이브 목록의 프리페치가 카드 수만큼 늘어나지 않는다", async ({ page }) => {
  /*
    카드 상세(/archive/records/<id>)로 가는 RSC 프리페치를 두 가지로 나눠 본다.

    - 라우트 트리(`next-router-segment-prefetch: /_tree`): 링크가 어느 라우트인지 알아내는
      작은 요청이다. 한 카드의 트리가 먼저 돌아오면 나머지 카드는 같은 라우트 패턴으로
      짐작해 건너뛰므로 몇 건이 나가는지는 타이밍에 달렸다(빠른 맥 1~2건, CI 는 카드마다).
      자동 프리페치에서도 카드 수만큼 나갈 수 있어 세지 않는다.
    - 그 밖의 요청(세그먼트 데이터): Partial Prefetching 의 자동 프리페치는 라우트당 App Shell
      하나를 받아 모든 카드가 공유하므로, 카드가 몇 장이든 한 카드 주소로만 나간다.
      카드에 `prefetch={true}` 를 붙이면 같은 세그먼트를 카드 id 마다 따로 받아 카드 주소마다
      생긴다(Partial Prefetching 을 끄면 카드마다 전체 동적 프리페치가 된다).

    그래서 세그먼트 데이터를 받는 카드 주소가 **하나**인지를 본다. 시드가 늘어도 이 1 은
    **올리면 안 된다** — 올리는 순간 이 테스트는 아무것도 지키지 못한다.

    소스 레벨 가드(`tests/unit/app-shared/public-bundle-policy.test.ts`)가
    `prefetch={true}` 자체를 막고, 이 테스트는 런타임에서 그 결과를 확인한다.
  */
  const isRecordRsc = (request: Request) =>
    request.headers()["rsc"] !== undefined &&
    new URL(request.url()).pathname.startsWith("/archive/records/");
  const dataTargets = new Set<string>();
  let treeRequests = 0;
  let inFlight = 0;
  let lastActivityAt = Date.now();
  page.on("request", (request) => {
    if (!isRecordRsc(request)) return;
    inFlight += 1;
    lastActivityAt = Date.now();
    if (request.headers()["next-router-segment-prefetch"] === "/_tree") {
      treeRequests += 1;
    } else {
      dataTargets.add(new URL(request.url()).pathname);
    }
  });
  const onSettled = (request: Request) => {
    if (!isRecordRsc(request)) return;
    inFlight -= 1;
    lastActivityAt = Date.now();
  };
  page.on("requestfinished", onSettled);
  page.on("requestfailed", onSettled);

  await page.goto("/archive/records", { waitUntil: "load" });
  await expect(page.getByTestId("archive-records-grid")).toBeVisible();

  // 첫 카드는 사진 행, 나머지는 안쪽 격자에 있어 직계 자식만 세면 1장으로 보인다.
  const cards = page
    .getByTestId("archive-records-grid")
    .locator("[data-testid^='archive-record-card-']");
  const cardCount = await cards.count();
  // 카드가 여러 장이어야 "프리페치가 카드 수를 따라가지 않는다"를 볼 수 있다.
  expect(cardCount).toBeGreaterThan(1);

  // 화면에 들어온 링크만 프리페치하므로 카드를 하나씩 화면에 들인다.
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded();
  }
  /*
    카드 프리페치가 다 끝날 때까지 기다린다. 끝나지 않는 조회수 요청이 있어
    networkidle 은 쓸 수 없으므로, 카드 주소로 가는 RSC 요청이 2초 동안 없을 때를 본다.
  */
  await expect
    .poll(
      () => dataTargets.size > 0 && inFlight === 0 && Date.now() - lastActivityAt > 2_000,
      { message: "카드 프리페치가 나가고 끝나야 한다", timeout: 15_000 },
    )
    .toBe(true);

  // 회귀 조사 시 실제 요청 목록이 로그에 남아야 한다.
  console.log(
    `[perf] archive cards=${cardCount} tree-prefetches=${treeRequests} data-prefetch-urls=${JSON.stringify([...dataTargets])}`,
  );
  expect([...dataTargets]).toHaveLength(1);
});
