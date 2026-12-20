import { describe, expect, it, vi } from "vitest";

// Worker에는 파일 시스템이 없다. 폰트·로고를 파일에서 읽으면 이 mock이 실패시킨다.
const { readFileMock } = vi.hoisted(() => ({
  readFileMock: vi.fn(async () => {
    throw new Error("Workers 에는 파일 시스템이 없다");
  }),
}));
vi.mock("node:fs/promises", () => ({ readFile: readFileMock }));

describe("renderOgCard", () => {
  it("파일 시스템을 읽지 않고 폰트·로고를 넣어 PNG 카드를 만든다", async () => {
    const { renderOgCard } = await import("@/features/seo/server/og-card");

    const response = await renderOgCard({
      title: "연영회 정기 전시",
      description: "연세대학교 중앙사진동아리",
    });
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect(readFileMock).not.toHaveBeenCalled();
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Array.from(bytes.slice(1, 4))).toEqual([0x50, 0x4e, 0x47]); // "PNG"
  }, 30_000);
});
