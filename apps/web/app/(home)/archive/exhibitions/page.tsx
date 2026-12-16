import type { Metadata } from "next";
import { listPublicExhibitions } from "@/features/public/services/public-read-service";
import { formatKoreanDateCompact } from "@/shared/utils/date-formatters";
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
  ROW_PORTRAIT_SIZES,
} from "@/app/(home)/_components/editorial-media";
import Reveal from "@/app/(home)/_components/reveal";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.archiveExhibitions);

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

export default async function ArchiveExhibitionsPage() {
  const exhibitions = await listPublicExhibitions();
  const exhibitionIds = exhibitions.map((e) => e.id);

  return (
    <div className="min-h-screen bg-(--bg-primary)">
      <JsonLd
        data={buildSectionPageJsonLd(
          resolveSiteUrl(),
          "CollectionPage",
          PAGE_SEO.archiveExhibitions,
          [{ name: "전시회", path: "/archive/exhibitions" }],
        )}
      />
      <div className="public-container pb-16 md:pb-24">
        <PageTitleHero
          eyebrow="Exhibitions"
          title="전시회"
          description="정기 사진전과 신인 사진전, 보도 사진전의 기록을 소개합니다."
        />

        {exhibitions.length === 0 ? (
          <p className="py-16 text-center text-base text-(--text-muted)">
            전시 정보가 없습니다.
          </p>
        ) : (
          <ArchiveViewCountsProvider
            resourceType="exhibition"
            resourceIds={exhibitionIds}
          >
            {/* 전시는 한 해에 몇 건뿐이라 포스터 한 장과 소개 글을 한 행씩 크게 보여 준다. */}
            <section
              className="space-y-20 md:space-y-32"
              data-testid="archive-exhibitions-grid"
            >
              {exhibitions.map((exhibition, index) => {
                const row = (
                  <ImageWithTextRow
                    href={`/archive/exhibitions/${exhibition.id}`}
                    testId={`archive-exhibition-card-${exhibition.id}`}
                    ariaLabel={`${exhibition.title} 상세 보기`}
                    imageUrl={exhibition.coverImageUrl}
                    imageAlt={exhibition.title}
                    sizes={ROW_PORTRAIT_SIZES}
                    // 첫 포스터가 목록의 LCP 요소다. 그 한 장만 eager.
                    isPriority={index === 0}
                    orientation="portrait"
                    reverse={index % 2 === 1}
                    subtitle={exhibition.place}
                    title={exhibition.title}
                    titleAs="h2"
                    meta={
                      <>
                        <span>
                          {formatKoreanDateCompact(exhibition.startDate)} ~{" "}
                          {formatKoreanDateCompact(exhibition.endDate)}
                        </span>
                        <ArchiveViewCounts resourceId={exhibition.id} />
                      </>
                    }
                    summary={summarizeRichTextHtml(exhibition.description, 180)}
                    ctaLabel="전시 보기"
                  />
                );
                // 첫 행은 화면에 바로 보이는 LCP 자리라 등장 애니메이션(처음엔 투명)을 걸지 않는다.
                return index === 0 ? (
                  <div key={exhibition.id}>{row}</div>
                ) : (
                  <Reveal key={exhibition.id}>{row}</Reveal>
                );
              })}
            </section>
          </ArchiveViewCountsProvider>
        )}
      </div>
    </div>
  );
}
