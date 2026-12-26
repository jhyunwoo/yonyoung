import { beforeEach, describe, expect, it, vi } from "vitest";

const { connection, getPublicActivityById, getPublicExhibitionById, renderOgCard } =
  vi.hoisted(() => ({
    connection: vi.fn(async () => undefined),
    getPublicActivityById: vi.fn(),
    getPublicExhibitionById: vi.fn(),
    renderOgCard: vi.fn(async () => new Response("png")),
  }));

vi.mock("next/server", () => ({ connection }));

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
    connection.mockClear();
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

  // 저장하면 장애가 끝난 뒤에도 기본 카드가 남고, 지어낸 id마다 저장소가 늘어난다.
  it("API 장애 때의 기본 카드는 저장하지 않는다", async () => {
    read.mockRejectedValue(new Error("upstream down"));

    await render();

    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("읽은 게시물의 카드는 저장할 수 있게 둔다", async () => {
    read.mockResolvedValue({
      title: "제목",
      startDate: 0,
      endDate: 0,
      place: "장소",
      coverImageUrl: null,
    });

    await render();

    expect(renderOgCard).toHaveBeenCalledTimes(1);
    expect(connection).not.toHaveBeenCalled();
  });
});
