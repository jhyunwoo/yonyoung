import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CDN_BASE_URL = "https://storage.yonyoung.moveto.kr";
const OBJECT_KEY = "activities/a/cover/b.jpg";
const PROXY_SRC = `/api/public/media/${OBJECT_KEY}?sig=abc`;

describe("AppImage", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_IMAGE_CDN_BASE_URL", CDN_BASE_URL);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("R2 이미지는 Cloudflare 변환본 srcSet 과 sizes 를 가진 img 로 그린다", async () => {
    const { AppImage } = await import("@/features/media/client/app-image");
    const { container } = render(
      <AppImage src={PROXY_SRC} alt="표지" width={1200} height={800} sizes="100vw" />,
    );
    const img = container.querySelector("img");

    expect(img?.getAttribute("srcset")).toContain(
      `${CDN_BASE_URL}/cdn-cgi/image/format=auto,fit=scale-down,metadata=none,onerror=redirect,width=640,quality=75/${OBJECT_KEY} 640w`,
    );
    expect(img?.getAttribute("sizes")).toBe("100vw");
    expect(img?.getAttribute("alt")).toBe("표지");
    expect(img?.getAttribute("loading")).toBe("lazy");
  });

  it("fill 은 부모를 채우는 absolute 스타일이다", async () => {
    const { AppImage } = await import("@/features/media/client/app-image");
    const { container } = render(<AppImage src={PROXY_SRC} alt="" fill />);
    const img = container.querySelector("img") as HTMLImageElement;

    expect(img.style.position).toBe("absolute");
    expect(img.style.width).toBe("100%");
    expect(img.style.height).toBe("100%");
    expect(img.getAttribute("width")).toBeNull();
  });

  it("priority 는 바로 내려받는다", async () => {
    const { AppImage } = await import("@/features/media/client/app-image");
    const { container } = render(
      <AppImage src={PROXY_SRC} alt="" width={400} height={300} priority />,
    );
    const img = container.querySelector("img") as HTMLImageElement;

    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("fetchpriority")).toBe("high");
  });

  it("호출 쪽이 준 fetchPriority 를 지우지 않는다", async () => {
    const { AppImage } = await import("@/features/media/client/app-image");
    const { container } = render(
      <AppImage src={PROXY_SRC} alt="" width={400} height={300} fetchPriority="high" />,
    );

    expect(container.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
  });

  it("로컬 이미지는 next/image 로 원본을 그대로 쓴다", async () => {
    const { AppImage } = await import("@/features/media/client/app-image");
    const { container } = render(
      <AppImage src="/logo.png" alt="로고" width={100} height={40} />,
    );
    const img = container.querySelector("img") as HTMLImageElement;

    expect(img.getAttribute("src")).not.toContain("/cdn-cgi/image/");
    expect(img.getAttribute("srcset") ?? "").not.toContain("/cdn-cgi/image/");
  });
});
