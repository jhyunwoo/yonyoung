import { expect, test } from "@playwright/test";
import { HERO_ACTIVITY_ID } from "./mock-api/seed";

test.use({ javaScriptEnabled: false });

test("home exposes club identity and search metadata without JavaScript", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle("연영회 | 연세대학교 사진 동아리");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("연영회");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    /정기 출사.*사진 세미나/,
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${baseURL}`,
  );
  const schemas = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  const organization = schemas
    .map((schema) => JSON.parse(schema))
    .find((schema) => schema["@type"] === "Organization");
  expect(organization).toMatchObject({
    name: "연영회",
    foundingDate: "1966",
    description: await page.locator('meta[name="description"]').getAttribute("content"),
  });
  await page.getByRole("link", { name: "사진 동아리 활동 소개", exact: true }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(
    page.getByRole("heading", { name: "연영회에서는 어떤 활동을 하나요?" }),
  ).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${baseURL}/about`,
  );
});

test("search crawlers can discover public pages", async ({ request, baseURL }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.ok()).toBe(true);
  expect(await robots.text()).toContain(`Sitemap: ${baseURL}/sitemap.xml`);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  for (const path of [
    "/",
    "/about",
    "/about/recruiting",
    "/about/graduation-snap",
    "/about/graduation-snap/portfolio",
  ]) {
    expect(xml).toContain(`<loc>${baseURL}${path}</loc>`);
  }
  expect(xml).not.toContain("/dashboard");
});

test("unmatched URLs return a Korean 404 page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("페이지를 찾을 수 없습니다 | 연영회");
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "찾으시는 페이지가 없습니다.",
  );
});

test("exhibition events carry the venue address for event search results", async ({
  page,
}) => {
  await page.goto("/archive/exhibitions/exh-1");
  const schemas = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  const event = schemas
    .map((schema) => JSON.parse(schema))
    .find((schema) => schema["@type"] === "ExhibitionEvent");
  expect(event?.location).toEqual({
    "@type": "Place",
    name: "연세대학교 학생회관",
    address: "서울특별시 서대문구 연세로 50",
  });
});

test("public pages allow large image previews and missing posts stay out of the index", async ({
  request,
}) => {
  const page = await (await request.get("/about")).text();
  expect(page).toContain('<meta name="robots" content="max-image-preview:large"');

  for (const path of ["/archive/records/nope", "/archive/exhibitions/nope"]) {
    const missing = await request.get(path);
    expect(missing.status()).toBe(404);
    expect(await missing.text()).toContain('content="noindex"');
  }
});

test("archive details link to their neighbours in the served HTML", async ({
  request,
}) => {
  const html = await (await request.get("/archive/records/act-2")).text();
  const nav = /<nav aria-label="다른 활동 기록".*?<\/nav>/s.exec(html)?.[0];
  expect(nav).toContain('href="/archive/records/act-1"');
  // 모의 API 는 시드 순서 그대로 준다. act-2 다음은 HERO_ACTIVITY_ID 다.
  expect(nav).toContain(`href="/archive/records/${HERO_ACTIVITY_ID}"`);
});
