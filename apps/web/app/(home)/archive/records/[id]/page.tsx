import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Suspense } from "react";
import {
  getPublicActivityById,
  getPublicAttachments,
  getUnavailableDetail,
  listPublicActivities,
} from "@/features/public/server/public-read-service";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";
import { summarizeRichTextHtml } from "@/features/media/model/rich-text";
import { RichTextContent } from "@/app/_components/rich-text-content";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/server/seo";
import JsonLd from "@/app/_components/json-ld";
import {
  buildBreadcrumbJsonLd,
  buildJsonLdImages,
  buildOrganizationRef,
  buildWebsiteId,
} from "@/features/seo/model/schema-builders";
import PageViewTracker from "@/app/_components/page-view-tracker";
import ArchiveDetailSkeleton from "@/app/(home)/_components/archive-detail-skeleton";
import {
  PhotoGallery,
  toDetailGalleryItems,
} from "@/app/(home)/_components/photo-gallery";
import AdjacentPosts from "@/app/(home)/_components/adjacent-posts";
import { AttachmentList } from "@/app/(home)/_components/attachment-list";
import {
  backLinkClass,
  eyebrowClass,
  pageTitleClass,
  sectionHeadingClass,
} from "@/app/(home)/_components/public-ui";

// 공개된 활동 전부를 빌드 시점에 굽는다. 목록에 없는 id는 App Shell을 받은 뒤
// 첫 방문에서 백그라운드로 채워져 캐시에 올라간다.
export { generateActivityStaticParams as generateStaticParams } from "@/features/public/server/public-static-params";

type RecordDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

const getActivity = cache(async (id: string) => {
  return getPublicActivityById(id).catch(() => getUnavailableDetail(id));
});

const buildActivityDescription = (description: string, title: string): string => {
  const summary = summarizeRichTextHtml(description, 145);
  const context = `연세대학교 중앙사진동아리 연영회의 ${title} 활동 사진과 기록을 확인하세요.`;
  // "61기 OT" 같은 한 줄 본문만 쓰면 검색 결과 설명에 누가·무엇인지가 빠진다.
  return summary.length < 50 ? `${summary} ${context}`.trim() : summary;
};

export async function generateMetadata({
  params,
}: RecordDetailPageProps): Promise<Metadata> {
  const { id } = await params;
  const activity = await getActivity(id);

  if (!activity) {
    notFound();
  }

  return createPageMetadata({
    title: `${activity.title} | 연영회 활동 기록`,
    description: buildActivityDescription(activity.description, activity.title),
    path: `/archive/records/${activity.id}`,
    type: "article",
    keywords: [
      activity.title,
      "연영회 활동",
      "연세대학교 사진동아리",
      "사진 동아리 활동 기록",
    ],
  });
}

/**
 * id에 의존하는 모든 것을 담는다.
 *
 * `await params`가 이 컴포넌트 안에서 일어나야 `generateStaticParams`에 없는 id로
 * 들어와도 바깥 프레임이 App Shell로 먼저 나갈 수 있다 (params를 페이지 최상단에서
 * await하면 셸이 특정 URL에 묶여 버린다).
 */
async function RecordDetailContent({ params }: RecordDetailPageProps) {
  const { id } = await params;
  const activity = await getActivity(id);

  if (!activity) {
    notFound();
  }

  // 활동이 있는지 본 뒤에 읽는다. 첨부 목록은 없는 활동에도 빈 배열로 성공하므로, 함께 읽으면 지어낸
  // id 마다 며칠짜리 캐시 항목이 쌓인다.
  const [attachments, activities] = await Promise.all([
    getPublicAttachments("activity", id),
    listPublicActivities(),
  ]);

  const siteUrl = resolveSiteUrl();
  const pageUrl = `${siteUrl}/archive/records/${activity.id}`;
  const description = buildActivityDescription(activity.description, activity.title);
  const activityJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${pageUrl}#article`,
    mainEntityOfPage: pageUrl,
    isPartOf: { "@id": buildWebsiteId(siteUrl) },
    headline: activity.title,
    description,
    image: buildJsonLdImages(activity.coverImageUrl, activity.detailImages),
    datePublished: new Date(activity.createdAt).toISOString(),
    dateModified: new Date(activity.updatedAt).toISOString(),
    inLanguage: "ko-KR",
    author: buildOrganizationRef(siteUrl),
    publisher: {
      ...buildOrganizationRef(siteUrl),
      logo: {
        "@type": "ImageObject",
        url: `${siteUrl}/android-chrome-512x512.png`,
      },
    },
  };
  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: "홈", url: siteUrl },
    { name: "활동 기록", url: `${siteUrl}/archive/records` },
    { name: activity.title, url: pageUrl },
  ]);

  return (
    <>
      <PageViewTracker pageType="activity" resourceId={id} />
      <JsonLd data={activityJsonLd} />
      <JsonLd data={breadcrumbJsonLd} />
      <header className="mb-12 md:mb-16">
        <p className={eyebrowClass}>Activity Record</p>
        <h1 className={`mt-4 max-w-4xl ${pageTitleClass}`}>{activity.title}</h1>
        <p className="mt-5 mb-0 text-base text-(--text-muted)">
          {formatKoreanDateRange(activity.startDate, activity.endDate)}
        </p>
        <RichTextContent
          html={activity.description}
          className="record-description public-rich-text mt-8 mb-0 max-w-3xl"
        />
      </header>

      <PhotoGallery
        items={toDetailGalleryItems(activity)}
        fallbackAspect={4 / 3}
        refAspect={1.5}
        data-testid="record-detail-gallery"
      />

      {attachments.length > 0 ? (
        <section className="mt-16 max-w-3xl md:mt-24">
          <p className={eyebrowClass}>Attachments</p>
          <h2 className={`mt-3 mb-6 ${sectionHeadingClass}`}>첨부 자료</h2>
          <AttachmentList
            attachments={attachments}
            data-testid="record-attachment-list"
          />
        </section>
      ) : null}

      <AdjacentPosts
        posts={activities}
        currentId={activity.id}
        basePath="/archive/records"
        label="다른 활동 기록"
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

export default function RecordDetailPage({ params }: RecordDetailPageProps) {
  return (
    <div className="min-h-screen bg-(--bg-primary) pt-6 pb-16 md:pt-10 md:pb-24">
      <div className="public-container">
        <Link href="/archive/records" className={`mb-8 md:mb-12 ${backLinkClass}`}>
          <span aria-hidden="true">←</span>
          활동 기록으로 돌아가기
        </Link>

        <Suspense
          fallback={
            <ArchiveDetailSkeleton
              tileAspect="aspect-[4/3]"
              data-testid="record-detail-skeleton"
            />
          }
        >
          <RecordDetailContent params={params} />
        </Suspense>
      </div>
    </div>
  );
}
