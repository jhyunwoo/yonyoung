import { expect, test } from "@playwright/test";

const MOCK_API = "http://127.0.0.1:4010";

/*
  빌드 뒤에 생긴 기록(generateStaticParams 에 없는 id)도 Worker 가 요청 때 렌더해야 한다.
  OpenNext 에는 이런 id 에서 Worker 가 멈추는 문제(#1518)가 있어 vinext 에서도 고정한다.
  모의 API 상태를 바꾸므로 테스트가 끝나면 되돌린다.
*/
test.describe("빌드 뒤 새 기록", () => {
  test.afterEach(async ({ request }) => {
    await request.post(`${MOCK_API}/__test/reset`);
  });

  test("상세 페이지와 OG 이미지가 10초 안에 렌더된다", async ({ request }) => {
    const created = await request.post(`${MOCK_API}/api/activities`, {
      headers: { "x-mock-role": "president", "content-type": "application/json" },
      data: { title: "빌드 뒤 만든 기록", description: "런타임 렌더 확인" },
    });
    expect(created.ok()).toBe(true);
    const { data } = (await created.json()) as { data: { id: string } };

    const page = await request.get(`/archive/records/${data.id}`, { timeout: 10_000 });
    expect(page.status()).toBe(200);
    const html = await page.text();
    expect(html).toContain("빌드 뒤 만든 기록");

    const ogUrl = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    expect(ogUrl).toBeTruthy();
    const og = await request.get(ogUrl!.replaceAll("&amp;", "&"), { timeout: 10_000 });
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toBe("image/png");
  });

  // 첫 방문자의 응답이 캐시에 남아 뒤에 온 미리보기 봇에게도 나간다. 카카오톡·네이버 봇은 JS 를
  // 실행하지 않으므로 그때도 메타 태그가 <head> 안에 있어야 한다.
  test("브라우저가 먼저 연 새 기록도 미리보기 봇이 head 에서 메타 태그를 읽는다", async ({
    request,
  }) => {
    const created = await request.post(`${MOCK_API}/api/activities`, {
      headers: { "x-mock-role": "president", "content-type": "application/json" },
      data: { title: "미리보기 확인 기록", description: "메타 태그 위치 확인" },
    });
    const { data } = (await created.json()) as { data: { id: string } };
    const url = `/archive/records/${data.id}`;

    await (await request.get(url)).text();
    for (const userAgent of [
      "facebookexternalhit/1.1; kakaotalk-scrap/1.0; +https://devtalk.kakao.com/t/scrap/33984",
      "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)",
    ]) {
      const response = await request.get(url, { headers: { "user-agent": userAgent } });
      expect(response.status()).toBe(200);
      const head = (await response.text()).split("</head>")[0];
      expect(head).toContain("<title>미리보기 확인 기록 | 연영회 활동 기록</title>");
      expect(head).toContain('property="og:title"');
      expect(head).toContain('property="og:image"');
    }
  });

  test("새 전시의 상세 페이지와 OG 이미지도 10초 안에 렌더된다", async ({ request }) => {
    const created = await request.post(`${MOCK_API}/api/exhibitions`, {
      headers: { "x-mock-role": "president", "content-type": "application/json" },
      data: { title: "빌드 뒤 만든 전시", description: "런타임 렌더 확인" },
    });
    expect(created.ok()).toBe(true);
    const { data } = (await created.json()) as { data: { id: string } };

    const page = await request.get(`/archive/exhibitions/${data.id}`, {
      timeout: 10_000,
    });
    expect(page.status()).toBe(200);
    const html = await page.text();
    expect(html).toContain("빌드 뒤 만든 전시");

    const ogUrl = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    expect(ogUrl).toBeTruthy();
    const og = await request.get(ogUrl!.replaceAll("&amp;", "&"), { timeout: 10_000 });
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toBe("image/png");
  });
});

test("정적 파일에도 보안 헤더와 캐시 정책이 붙는다", async ({ request }) => {
  const response = await request.get("/yonyong-logo-white.png");

  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe(
    "public, max-age=3600, stale-while-revalidate=86400",
  );
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
});
