import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { AppImage as Image } from "@/features/media/client/app-image";
import Link from "next/link";
import { getPublicGraduationSnap } from "@/features/public/server/public-read-service";
import { formatGraduationSnapPeriod } from "@/features/public/model/graduation-snap";
import { shouldUseUnoptimizedImage } from "@/features/media/model/image-utils";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/server/seo";
import { PAGE_SEO } from "@/features/seo/server/page-seo";
import JsonLd from "@/app/_components/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/model/schema-builders";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";
import { backLinkClass } from "@/app/(home)/_components/public-ui";
import type { PhotoGalleryItem } from "@/app/(home)/_components/photo-gallery";
import { PhotoGalleryController } from "@/app/(home)/_components/photo-gallery-controller";
import ApplyButton from "@/app/(home)/about/graduation-snap/_components/apply-button";
import { SECONDARY_BUTTON_CLASS } from "@/app/(home)/about/graduation-snap/_components/button-classes";
import ClosingPanel from "@/app/(home)/about/graduation-snap/_components/closing-panel";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.graduationSnapPortfolio);

/** 크기를 모르는 사진(HEIC 등)은 시안의 세로 사진 비율로 먼저 그리고, 로드 뒤 실제 비율로 고친다. */
const FALLBACK_ASPECT = 3 / 4;

/*
  한 칸 폭: 모바일 2단(gap-3), md부터 3단(gap-4). public-container 가 1312px 에 닿는 ≥1440px 에서
  (1312 - 32) / 3 ≈ 427px, 그 아래는 거터를 빼면 화면의 33%(모바일 50%)보다 좁다.
*/
const PORTFOLIO_TILE_SIZES = "(min-width: 1440px) 427px, (min-width: 768px) 33vw, 50vw";

const readStoredAspect = (item: PhotoGalleryItem): number | null =>
  item.width && item.height ? item.width / item.height : null;

/**
 * 포트폴리오 사진 한 칸 — 서버 컴포넌트다.
 *
 * 높이가 다른 사진을 CSS columns 로 세로 단에 흘려 놓는다. 프레임 비율이 곧 사진 비율이라
 * 크롭되지 않는다. 누르면 아카이브 갤러리와 같은 라이트박스가 열린다 — 클릭은 상위
 * `PhotoGalleryController` 가 `data-photo-index` 로 받고, 크기를 모르는 사진은 로드 뒤
 * `--photo-aspect` 를 실제 비율로 고쳐 쓴다.
 */
function PortfolioTile({ item, index }: { item: PhotoGalleryItem; index: number }) {
  const storedAspect = readStoredAspect(item);

  return (
    <li
      className="relative mb-3 aspect-(--photo-aspect) break-inside-avoid overflow-hidden bg-(--surface-muted) md:mb-4"
      style={
        {
          "--photo-aspect": (storedAspect ?? FALLBACK_ASPECT).toFixed(4),
        } as CSSProperties
      }
      data-photo-index={index}
      // 로딩 스켈레톤. 아일랜드가 하이드레이션 전에 data-image-loaded 를 붙일 수 있어 경고를 끈다
      data-image-skeleton
      suppressHydrationWarning
      {...(storedAspect === null ? { "data-photo-measure": "" } : {})}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-zoom-in focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--text-primary)"
        aria-label={`${item.alt} 크게 보기`}
        data-testid={`graduation-snap-portfolio-photo-${index + 1}`}
      >
        <Image
          src={item.imageUrl}
          alt={item.alt}
          fill
          unoptimized={shouldUseUnoptimizedImage(item.imageUrl)}
          sizes={PORTFOLIO_TILE_SIZES}
          className="object-cover"
          // CSS columns 는 열을 위에서 아래로 채우므로 두 번째 사진은 첫 줄이 아니라 첫 열의
          // 두 번째 칸이다. 첫 줄에 있다고 확실한 첫 사진만 바로, 먼저 받고 나머지는 스크롤에 맞춰 받는다.
          loading={index === 0 ? "eager" : "lazy"}
          fetchPriority={index === 0 ? "high" : "auto"}
        />
      </button>
    </li>
  );
}

/** Instant Navigation 계약 — `../page.tsx` 와 같다. */
export const instant = true;

export default async function GraduationSnapPortfolioPage() {
  const snap = await getPublicGraduationSnap();
  const items: PhotoGalleryItem[] = snap.portfolioImages.map((image, index) => ({
    key: `portfolio-${index + 1}`,
    imageUrl: image.imageUrl,
    alt: `연영회 졸업스냅 포트폴리오 ${index + 1}`,
    width: image.width,
    height: image.height,
  }));
  const hasTitleDescription =
    snap.portfolioDescription.length > 0 || snap.credit.length > 0;

  return (
    <div
      className="min-h-screen bg-(--bg-primary)"
      data-testid="about-graduation-snap-portfolio-page"
    >
      <JsonLd
        data={buildSectionPageJsonLd(
          resolveSiteUrl(),
          "CollectionPage",
          PAGE_SEO.graduationSnapPortfolio,
          [
            { name: "소개", path: "/about" },
            { name: "졸업스냅 프로젝트", path: "/about/graduation-snap" },
            { name: "포트폴리오", path: "/about/graduation-snap/portfolio" },
          ],
        )}
      />
      <div className="public-container pt-6 pb-16 md:pt-10 md:pb-24">
        <Link
          href="/about/graduation-snap"
          className={backLinkClass}
          data-testid="graduation-snap-portfolio-back"
        >
          <span aria-hidden="true">←</span> 졸업스냅 프로젝트 안내로 돌아가기
        </Link>

        <PageTitleHero
          eyebrow="Portfolio"
          title="졸업스냅 포트폴리오"
          description={
            hasTitleDescription ? (
              <>
                {snap.portfolioDescription}
                {snap.credit ? (
                  <span className="mt-2 block text-sm">— by {snap.credit} —</span>
                ) : null}
              </>
            ) : undefined
          }
        />

        {items.length > 0 ? (
          <PhotoGalleryController
            items={items}
            fallbackAspect={FALLBACK_ASPECT}
            refAspect={FALLBACK_ASPECT}
            className="columns-2 gap-3 md:columns-3 md:gap-4"
            data-testid="graduation-snap-portfolio-gallery"
          >
            {items.map((item, index) => (
              <PortfolioTile key={item.key} item={item} index={index} />
            ))}
          </PhotoGalleryController>
        ) : (
          <p
            className="text-center text-base text-(--text-muted)"
            data-testid="graduation-snap-portfolio-empty"
          >
            포트폴리오 사진을 준비하고 있습니다.
          </p>
        )}

        <ClosingPanel
          title={snap.portfolioClosingTitle}
          text={`신청 기간 ${formatGraduationSnapPeriod(snap.applyStartDate, snap.applyEndDate)}`}
          data-testid="graduation-snap-portfolio-closing"
          actions={
            <>
              <ApplyButton
                applyUrl={snap.applyUrl}
                label={snap.applyButtonLabel}
                applyEndDate={snap.applyEndDate}
                data-testid="graduation-snap-portfolio-cta-apply"
              />
              <Link
                href="/about/graduation-snap"
                className={SECONDARY_BUTTON_CLASS}
                data-testid="graduation-snap-portfolio-cta-info"
              >
                프로젝트 안내 보기
              </Link>
            </>
          }
        />
      </div>
    </div>
  );
}
