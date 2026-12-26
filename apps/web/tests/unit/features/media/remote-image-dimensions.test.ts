import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  readRemoteImageDimensions,
  resolveImageProbeUrl,
} from "@/features/media/server/remote-image-dimensions";

const { cacheLife } = vi.hoisted(() => ({
  cacheLife: vi.fn<(profile: string) => void>(),
}));

vi.mock("next/cache", () => ({
  cacheLife: (profile: string) => cacheLife(profile),
}));

const SITE_URL = "https://app.example.com";
const CDN_URL = "https://media.example.com";

/** 시그니처 + IHDR 까지의 최소 PNG 헤더 */
const pngHeader = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(24);
  bytes.set([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  ]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
};

/** 주어진 조각을 차례로 흘려보내고, 취소되면 그 사실을 기록하는 응답 본문 */
const streamOf = (chunks: Uint8Array[], onCancel: () => void) => {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index]);
        index += 1;
      } else {
        controller.close();
      }
    },
    cancel: onCancel,
  });
};

describe("resolveImageProbeUrl", () => {
  const options = { siteUrl: SITE_URL, cdnBaseUrl: CDN_URL };

  it("공개 미디어 프록시 URL 은 CDN 의 같은 오브젝트 직접 URL 로 바꾼다", () => {
    expect(
      resolveImageProbeUrl(
        "https://api.example.com/api/public/media/exhibitions/u1/cover/poster%201.jpg?sig=abc",
        options,
      ),
    ).toBe(`${CDN_URL}/exhibitions/u1/cover/poster%201.jpg`);
    expect(
      resolveImageProbeUrl("/api/public/media/exhibitions/a.png?sig=x", options),
    ).toBe(`${CDN_URL}/exhibitions/a.png`);
  });

  it("CDN 이 없으면 사이트 오리진의 프록시 URL 만 그대로 받는다", () => {
    const noCdn = { siteUrl: SITE_URL, cdnBaseUrl: undefined };
    expect(resolveImageProbeUrl(`${SITE_URL}/api/public/media/a.png?sig=x`, noCdn)).toBe(
      `${SITE_URL}/api/public/media/a.png?sig=x`,
    );
    expect(
      resolveImageProbeUrl("https://evil.example.com/api/public/media/a.png", noCdn),
    ).toBeNull();
  });

  it.each([
    "cdn-cgi/image/width=10/a.jpg",
    "/cdn-cgi/trace",
    "CDN%2Dcgi/trace",
    "%63dn-cgi/trace",
    "%E0%A4%A",
  ])(
    "공개 미디어 프록시 URL 로 CDN 의 변환 경로(%s)를 가리킬 수 없다",
    (objectPath) => {
      expect(
        resolveImageProbeUrl(`${SITE_URL}/api/public/media/${objectPath}`, options),
      ).toBeNull();
    },
  );

  it.each(["//cdn-cgi/trace", "/cdn%2Dcgi/trace", "/%63dn-cgi/trace"])(
    "CDN 직접 URL 로도 변환 경로(%s)를 가리킬 수 없다",
    (path) => {
      expect(resolveImageProbeUrl(`${CDN_URL}${path}`, options)).toBeNull();
    },
  );

  it("CDN 직접 URL 은 받고, 변환 경로·다른 호스트·루프백은 거부한다", () => {
    expect(resolveImageProbeUrl(`${CDN_URL}/exhibitions/a.jpg`, options)).toBe(
      `${CDN_URL}/exhibitions/a.jpg`,
    );
    expect(
      resolveImageProbeUrl(`${CDN_URL}/cdn-cgi/image/width=10/a.jpg`, options),
    ).toBeNull();
    expect(resolveImageProbeUrl("http://127.0.0.1/internal.png", options)).toBeNull();
    expect(
      resolveImageProbeUrl("https://images.mock.local/exh-1-cover.jpg", options),
    ).toBeNull();
    expect(resolveImageProbeUrl("file:///etc/passwd", options)).toBeNull();
  });
});

describe("readRemoteImageDimensions", () => {
  const originalSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  const originalCdnUrl = process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SITE_URL = SITE_URL;
    process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL = CDN_URL;
    fetchMock.mockReset();
    cacheLife.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalSiteUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SITE_URL;
    } else {
      process.env.NEXT_PUBLIC_SITE_URL = originalSiteUrl;
    }
    if (originalCdnUrl === undefined) {
      delete process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_IMAGE_CDN_BASE_URL = originalCdnUrl;
    }
  });

  it("Range 로 앞부분만 요청하고, 크기를 읽으면 나머지는 받지 않는다", async () => {
    const header = pngHeader(3000, 2000);
    const onCancel = vi.fn();
    const rest = new Uint8Array(1024);
    fetchMock.mockResolvedValue(
      new Response(
        streamOf([header.subarray(0, 10), header.subarray(10), rest], onCancel),
        {
          status: 206,
        },
      ),
    );

    await expect(
      readRemoteImageDimensions(`${CDN_URL}/exhibitions/a.png`),
    ).resolves.toEqual({
      width: 3000,
      height: 2000,
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${CDN_URL}/exhibitions/a.png`);
    expect(new Headers(init?.headers).get("range")).toMatch(/^bytes=0-\d+$/);
    expect(init?.redirect).toBe("error");
    expect(onCancel).toHaveBeenCalled();
    expect(cacheLife).toHaveBeenCalledWith("days");
  });

  it("허용되지 않은 URL 이나 빈 값은 요청하지 않고 null", async () => {
    await expect(
      readRemoteImageDimensions("https://images.mock.local/a.jpg"),
    ).resolves.toBeNull();
    await expect(readRemoteImageDimensions(null)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("HTTP 오류·네트워크 오류·이미지가 아닌 본문이면 null", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();

    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();

    fetchMock.mockResolvedValueOnce(new Response("<html></html>", { status: 200 }));
    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();
  });

  it("실패 본문은 읽지 않고 취소한다", async () => {
    const onCancel = vi.fn();
    fetchMock.mockResolvedValueOnce(
      new Response(streamOf([new Uint8Array(16)], onCancel), { status: 404 }),
    );

    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();
    expect(onCancel).toHaveBeenCalled();
  });

  it.each([
    ["네트워크 오류", () => fetchMock.mockRejectedValueOnce(new Error("fetch failed"))],
    ["5xx", () => fetchMock.mockResolvedValueOnce(new Response("down", { status: 503 }))],
    ["429", () => fetchMock.mockResolvedValueOnce(new Response("slow", { status: 429 }))],
  ])("일시 실패(%s)는 짧게(minutes) 캐시한다", async (_name, arrange) => {
    arrange();
    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();
    expect(cacheLife.mock.calls).toEqual([["minutes"]]);
  });

  it.each([
    ["404", () => fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }))],
    [
      "해석할 수 없는 본문",
      () =>
        fetchMock.mockResolvedValueOnce(new Response("<html></html>", { status: 200 })),
    ],
  ])("다시 해도 같을 실패(%s)는 길게(hours) 캐시한다", async (_name, arrange) => {
    arrange();
    await expect(readRemoteImageDimensions(`${CDN_URL}/a.png`)).resolves.toBeNull();
    expect(cacheLife.mock.calls).toEqual([["hours"]]);
  });
});
