import type { Metadata } from "next";
import { listPublicActivities } from "@/features/public/services/public-read-service";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";
import { summarizeRichTextHtml } from "@/features/media/rich-text/rich-text";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";
import ArchiveViewCounts, {
  ArchiveViewCountsProvider,
} from "@/app/(home)/_components/archive-view-counts";
import {
  ImageWithTextRow,
  PhotoCaptionCard,
  ROW_LANDSCAPE_SIZES,
} from "@/app/(home)/_components/editorial-media";

/*
  가장 최근 활동 한 건은 큰 사진 행으로, 나머지는 테두리 없는 3열 격자(사진 아래 캡션)로 둔다.
  3열 한 칸은 ≥1440px 에서 (1312 - 2 × 40) / 3 ≈ 411px, lg 이상은 화면의 30% 미만,
  sm 이상 2열은 46% 미만이다.
*/
const RECORD_GRID_SIZES =
  "(min-width: 1440px) 411px, (min-width: 1024px) 30vw, (min-width: 640px) 46vw, calc(100vw - 40px)";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.archiveRecords);

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

export default async function ArchiveRecordsPage() {
  const activities = await listPublicActivities();
  const activityIds = activities.map((a) => a.id);
  const [latestActivity, ...otherActivities] = activities;

  return (
    <div className="min-h-screen bg-(--bg-primary)">
      <JsonLd
        data={buildSectionPageJsonLd(
          resolveSiteUrl(),
          "CollectionPage",
          PAGE_SEO.archiveRecords,
          [{ name: "활동 기록", path: "/archive/records" }],
        )}
      />
      <div className="public-container pb-16 md:pb-24">
        <PageTitleHero
          eyebrow="Archive"
          title="활동 기록"
          description="출사와 프로젝트, 교류 활동을 사진과 함께 기록합니다."
        />

        {activities.length === 0 ? (
          <p className="text-center text-base text-(--text-muted)">준비 중입니다.</p>
        ) : (
          <ArchiveViewCountsProvider resourceType="activity" resourceIds={activityIds}>
            <div data-testid="archive-records-grid">
              {latestActivity ? (
                <ImageWithTextRow
                  href={`/archive/records/${latestActivity.id}`}
                  testId={`archive-record-card-${latestActivity.id}`}
                  ariaLabel={`${latestActivity.title} 상세 보기`}
                  imageUrl={latestActivity.coverImageUrl}
                  imageAlt={latestActivity.title}
                  sizes={ROW_LANDSCAPE_SIZES}
                  // 첫 사진이 목록의 LCP 요소다. 상세 갤러리 첫 장과 같은 이유로 그 한 장만 eager.
                  isPriority
                  subtitle="Latest"
                  title={latestActivity.title}
                  titleAs="h2"
                  meta={
                    <>
                      <span>
                        {formatKoreanDateRange(
                          latestActivity.startDate,
                          latestActivity.endDate,
                        )}
                      </span>
                      <ArchiveViewCounts resourceId={latestActivity.id} />
                    </>
                  }
                  summary={summarizeRichTextHtml(latestActivity.description, 160)}
                  ctaLabel="활동 기록 보기"
                />
              ) : null}

              {otherActivities.length > 0 ? (
                <div className="mt-20 grid grid-cols-1 gap-x-10 gap-y-14 sm:grid-cols-2 md:mt-28 md:gap-y-16 lg:grid-cols-3">
                  {otherActivities.map((activity) => (
                    <PhotoCaptionCard
                      key={activity.id}
                      href={`/archive/records/${activity.id}`}
                      testId={`archive-record-card-${activity.id}`}
                      ariaLabel={`${activity.title} 상세 보기`}
                      imageUrl={activity.coverImageUrl}
                      imageAlt={activity.title}
                      sizes={RECORD_GRID_SIZES}
                      meta={
                        <>
                          <span>
                            {formatKoreanDateRange(activity.startDate, activity.endDate)}
                          </span>
                          <ArchiveViewCounts resourceId={activity.id} />
                        </>
                      }
                      title={activity.title}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </ArchiveViewCountsProvider>
        )}
      </div>
    </div>
  );
}
