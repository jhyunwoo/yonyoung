import { connection } from "next/server";
import { getPublicExhibitionById } from "@/features/public/server/public-read-service";
import { formatKoreanDateCompact } from "@/shared/utils/date-formatters";
import { loadOgCoverImage } from "@/features/seo/server/og-cover-image";
import {
  OG_CONTENT_TYPE,
  OG_IMAGE_SIZE,
  renderOgCard,
} from "@/features/seo/server/og-card";
import { PAGE_SEO } from "@/features/seo/server/page-seo";

// 페이지와 같은 목록을 써서 공개된 전시의 OG 이미지를 전부 빌드 시점에 PNG로 굽는다.
export { generateExhibitionStaticParams as generateStaticParams } from "@/features/public/server/public-static-params";

export const alt = "연영회 전시 미리보기 이미지";
export const size = OG_IMAGE_SIZE;
export const contentType = OG_CONTENT_TYPE;

type OpenGraphImageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function OpenGraphImage({ params }: OpenGraphImageProps) {
  const { id } = await params;
  const exhibition = await getPublicExhibitionById(id).catch(() => undefined);

  // 페이지도 404인 id다. 지어낸 id마다 PNG를 새로 그리면 CPU만 쓰므로 그리지 않는다.
  if (exhibition === null) {
    return new Response(null, { status: 404 });
  }

  if (!exhibition) {
    // API 장애로 읽지 못함 — 전시 아카이브 기본 카드로 대체한다.
    // connection() 은 이 응답을 저장하지 않게 한다. 저장하면 장애가 끝나도 기본 카드가 남고,
    // 지어낸 id마다 항목이 하나씩 생긴다.
    await connection();
    return renderOgCard({
      title: PAGE_SEO.archiveExhibitions.title,
      description: PAGE_SEO.archiveExhibitions.description,
    });
  }

  const period = `${formatKoreanDateCompact(exhibition.startDate)} ~ ${formatKoreanDateCompact(exhibition.endDate)}`;

  return renderOgCard({
    title: exhibition.title,
    description: PAGE_SEO.archiveExhibitions.description,
    meta: `${period} · ${exhibition.place}`,
    coverImageDataUrl: await loadOgCoverImage(exhibition.coverImageUrl),
  });
}
