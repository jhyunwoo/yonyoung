import type { Page } from "@playwright/test";

// 1×1 PNG
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

export const pngFile = (name: string) => ({
  name,
  mimeType: "image/png",
  buffer: PNG_BYTES,
});

/**
 * CSP connect-src는 동일 출처와 R2만 허용하므로, presign 응답의 업로드 URL을 같은 출처의
 * 가짜 경로로 바꾸고 그 PUT을 브라우저 단에서 200으로 응답한다. 예약·정산 흐름 자체는
 * 실제 BFF → mock API를 그대로 거친다.
 */
export const routeUploadsToSameOrigin = async (page: Page) => {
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
