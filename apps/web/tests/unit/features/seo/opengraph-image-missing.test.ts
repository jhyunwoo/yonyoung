import { beforeEach, describe, expect, it, vi } from "vitest";

const { getPublicActivityById, getPublicExhibitionById, renderOgCard } = vi.hoisted(
  () => ({
    getPublicActivityById: vi.fn(),
    getPublicExhibitionById: vi.fn(),
    renderOgCard: vi.fn(async () => new Response("png")),
  }),
);

vi.mock("@/features/public/server/public-read-service", () => ({
  getPublicActivityById,
  getPublicExhibitionById,
}));
vi.mock("@/features/public/server/public-static-params", () => ({
  generateActivityStaticParams: vi.fn(),
  generateExhibitionStaticParams: vi.fn(),
}));
vi.mock("@/features/seo/server/og-cover-image", () => ({ loadOgCoverImage: vi.fn() }));
vi.mock("@/features/seo/server/og-card", () => ({
  OG_CONTENT_TYPE: "image/png",
  OG_IMAGE_SIZE: { width: 1200, height: 630 },
  renderOgCard,
}));

import ExhibitionImage from "@/app/(home)/archive/exhibitions/[id]/opengraph-image";
import RecordImage from "@/app/(home)/archive/records/[id]/opengraph-image";

describe.each([
  ["활동", RecordImage, getPublicActivityById],
  ["전시", ExhibitionImage, getPublicExhibitionById],
])("%s OG 이미지", (_label, OpenGraphImage, read) => {
  const render = () =>
    OpenGraphImage({
      params: Promise.resolve({ id: "20000000-0000-4000-8000-000000000001" }),
    });

  beforeEach(() => {
    renderOgCard.mockClear();
  });

  // 지어낸 id마다 PNG를 새로 그리면 로그인 없이 웹 서버의 CPU를 쓰게 만들 수 있다.
  it("없는 id에는 이미지를 그리지 않고 404를 돌려준다", async () => {
    read.mockResolvedValue(null);

    expect((await render()).status).toBe(404);
    expect(renderOgCard).not.toHaveBeenCalled();
  });

  it("API 장애에는 기본 카드로 대체한다", async () => {
    read.mockRejectedValue(new Error("upstream down"));

    expect((await render()).status).toBe(200);
    expect(renderOgCard).toHaveBeenCalledTimes(1);
  });
});
