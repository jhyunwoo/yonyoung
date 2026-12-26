import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Suspense } from "react";
import {
  getPublicExhibitionById,
  getUnavailableDetail,
  listPublicExhibitions,
} from "@/features/public/server/public-read-service";
import { formatKoreanDateCompact } from "@/shared/utils/date-formatters";
import { summarizeRichTextHtml } from "@/features/media/model/rich-text";
import { RichTextContent } from "@/app/_components/rich-text-content";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/server/seo";
import JsonLd from "@/app/_components/json-ld";
import {
  buildBreadcrumbJsonLd,
  buildJsonLdImages,
  buildOrganizationRef,
} from "@/features/seo/model/schema-builders";
import PageViewTracker from "@/app/_components/page-view-tracker";
import ArchiveDetailSkeleton from "@/app/(home)/_components/archive-detail-skeleton";
import {
  backLinkClass,
  eyebrowClass,
  pageTitleClass,
} from "@/app/(home)/_components/public-ui";
import AdjacentPosts from "@/app/(home)/_components/adjacent-posts";
import {
  PhotoGallery,
  toDetailGalleryItems,
} from "@/app/(home)/_components/photo-gallery";

// 공개된 전시 전부를 빌드 시점에 굽는다. 목록에 없는 id는 App Shell을 받은 뒤
// 첫 방문에서 백그라운드로 채워져 캐시에 올라간다.
export { generateExhibitionStaticParams as generateStaticParams } from "@/features/public/server/public-static-params";

type ExhibitionDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

const getExhibition = cache(async (id: string) => {
  return getPublicExhibitionById(id).catch(() => getUnavailableDetail(id));
});

const koreanIsoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Seoul",
});

const formatKoreanIsoDate = (timestampMs: number): string => {
  return koreanIsoDateFormatter.format(timestampMs);
};

const buildExhibitionDescription = (
  description: string,
  title: string,
  place: string,
): string => {
  const summary = summarizeRichTextHtml(description, 135);
  const context = `${place}에서 열린 연세대학교 중앙사진동아리 연영회 ${title}의 전시 정보와 작품 사진을 확인하세요.`;
  // 한 줄 본문만 쓰면 검색 결과 설명에 누가·어디서인지가 빠진다.
  return summary.length < 50 ? `${summary} ${context}`.trim() : summary;
};

export async function generateMetadata({
  params,
}: ExhibitionDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const exhibition = await getExhibition(id);

  if (!exhibition) {
    notFound();
  }

  return createPageMetadata({
    title: `${exhibition.title} | 연영회 전시`,
    description: buildExhibitionDescription(
      exhibition.description,
      exhibition.title,
      exhibition.place,
    ),
    path: `/archive/exhibitions/${exhibition.id}`,
    keywords: [exhibition.title, "연영회 전시", "연세대학교 사진전", "대학생 사진 전시"],
  });
}

/**
 * id에 의존하는 모든 것을 담는다.
 *
 * `await params`가 이 컴포넌트 안에서 일어나야 `generateStaticParams`에 없는 id로
 * 들어와도 바깥 프레임이 App Shell로 먼저 나갈 수 있다.
 */
async function ExhibitionDetailContent({ params }: ExhibitionDetailPageProps) {
  const { id } = await params;
  const exhibition = await getExhibition(id);

  if (!exhibition) {
    notFound();
  }

  const exhibitions = await listPublicExhibitions();

  const siteUrl = resolveSiteUrl();
  const pageUrl = `${siteUrl}/archive/exhibitions/${exhibition.id}`;
  const description = buildExhibitionDescription(
    exhibition.description,
    exhibition.title,
    exhibition.place,
  );
  const exhibitionJsonLd = {
    "@context": "https://schema.org",
    // Event 의 하위 유형이라 Google 이벤트 결과 대상은 그대로다.
    "@type": "ExhibitionEvent",
    "@id": `${pageUrl}#event`,
    name: exhibition.title,
    description,
    url: pageUrl,
    image: buildJsonLdImages(exhibition.coverImageUrl, exhibition.detailImages),
    startDate: formatKoreanIsoDate(exhibition.startDate),
    endDate: formatKoreanIsoDate(exhibition.endDate),
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    inLanguage: "ko-KR",
    location: {
      "@type": "Place",
      name: exhibition.place,
      // Google 이벤트 결과는 오프라인 행사의 주소를 요구한다. 입력된 전시만 담는다.
      ...(exhibition.placeAddress ? { address: exhibition.placeAddress } : {}),
    },
    organizer: buildOrganizationRef(siteUrl),
  };
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "홈", url: siteUrl },
    { name: "전시회", url: `${siteUrl}/archive/exhibitions` },
    { name: exhibition.title, url: pageUrl },
  ]);

  return (
    <>
      <PageViewTracker pageType="exhibition" resourceId={id} />
      <JsonLd data={exhibitionJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <header className="mb-12 md:mb-16">
        <p className={eyebrowClass}>Exhibition</p>
        <h1 className={`mt-4 max-w-4xl ${pageTitleClass}`}>{exhibition.title}</h1>
        <div className="mt-5 space-y-1 text-base text-(--text-muted)">
          <p className="m-0">
            {formatKoreanDateCompact(exhibition.startDate)} ~{" "}
            {formatKoreanDateCompact(exhibition.endDate)}
          </p>
          <p className="m-0 text-(--text-secondary)">{exhibition.place}</p>
          {exhibition.placeAddress ? (
            <p className="m-0 text-sm">{exhibition.placeAddress}</p>
          ) : null}
        </div>
        <RichTextContent
          html={exhibition.description}
          className="exhibition-description public-rich-text mt-8 mb-0 max-w-3xl"
        />
      </header>

      <PhotoGallery
        items={toDetailGalleryItems(exhibition)}
        fallbackAspect={2 / 3}
        refAspect={0.75}
        data-testid="exhibition-detail-gallery"
      />

      <AdjacentPosts
        posts={exhibitions}
        currentId={exhibition.id}
        basePath="/archive/exhibitions"
        label="다른 전시"
      />
    </>
  );
}

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

export default function ExhibitionDetailPage({ params }: ExhibitionDetailPageProps) {
  return (
    <div className="min-h-screen bg-(--bg-primary) pt-6 pb-16 md:pt-10 md:pb-24">
      <div className="public-container">
        <Link href="/archive/exhibitions" className={`mb-8 md:mb-12 ${backLinkClass}`}>
          <span aria-hidden="true">←</span>
          전시 아카이브로 돌아가기
        </Link>

        <Suspense
          fallback={
            <ArchiveDetailSkeleton
              metaLines={2}
              tileAspect="aspect-[2/3]"
              data-testid="exhibition-detail-skeleton"
            />
          }
        >
          <ExhibitionDetailContent params={params} />
        </Suspense>
      </div>
    </div>
  );
}
