import Image from "next/image";
import Link from "next/link";
import type { ApiActivity, ApiExhibition } from "@yonyoung/contracts";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";
import { shouldUseUnoptimizedImage } from "@/features/media/images/image-utils";
import HeroParallax from "@/app/(home)/_components/hero-parallax";
import {
  buttonOutlineClass,
  buttonPrimaryClass,
  eyebrowClass,
} from "@/app/(home)/_components/public-ui";

type HeroShowcaseProps = {
  /** 서버에서 이미 고른 노출 대상 전시 (`getFeaturedPublicExhibition`) */
  featuredExhibition: ApiExhibition | null;
  recentActivities: ApiActivity[];
};

/**
 * 히어로 사진 한 장이 필요로 하는 것의 전부.
 *
 * 레이아웃은 이 모양만 안다. 전시가 아닌 다른 대상(활동 · 졸업 스냅 등)을 히어로에
 * 올릴 때는 그 대상을 이 모양으로 바꾸는 함수 하나만 추가하면 된다.
 */
type HeroFeature = {
  href: string;
  imageUrl: string;
  imageAlt: string;
  /** 사진 위 작은 대문자 라벨 (Latest Exhibition …) */
  eyebrow: string;
  title: string;
  /** 제목 아래 한 줄 (기간 · 장소 등) */
  meta: string | null;
  /** 링크의 data-testid — e2e 가 대상별로 찾는다 */
  testId: string;
};

const toExhibitionFeature = (exhibition: ApiExhibition): HeroFeature => ({
  href: `/archive/exhibitions/${exhibition.id}`,
  imageUrl: exhibition.coverImageUrl,
  imageAlt: exhibition.title,
  eyebrow: "Latest Exhibition",
  title: exhibition.title,
  meta: `${formatKoreanDateRange(exhibition.startDate, exhibition.endDate)} · ${exhibition.place}`,
  testId: `home-hero-exhibition-card-${exhibition.id}`,
});

/*
  전면 사진의 높이. 헤더 아래부터 화면 끝까지(데스크톱) — 모바일은 다음 내용이
  조금 보이도록 82svh 까지만 쓴다. 너무 낮은 화면에서 제목이 사진 밖으로 밀려나지
  않게 최소 높이를 둔다.
*/
const HERO_PHOTO_HEIGHT_CLASS =
  "h-[calc(82svh-var(--public-header-height-mobile))] min-h-[26rem] md:h-[calc(100svh-var(--public-header-height-desktop))] md:min-h-[34rem]";

function HeroFeaturePhoto({ feature }: { feature: HeroFeature }) {
  return (
    <Link
      href={feature.href}
      className={`group relative block overflow-hidden bg-(--surface-muted) focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white ${HERO_PHOTO_HEIGHT_CLASS}`}
      data-testid={feature.testId}
      aria-label={`${feature.title} 상세 보기`}
    >
      {/* 패럴랙스로 사진이 최대 110px 내려가므로 프레임 위로 그만큼 더 잡아 둔다(globals.css). */}
      <div
        className="hero-parallax-image absolute inset-x-0 -top-[110px] bottom-0"
        data-image-skeleton
        suppressHydrationWarning
      >
        <Image
          src={feature.imageUrl}
          alt={feature.imageAlt}
          fill
          priority
          fetchPriority="high"
          unoptimized={shouldUseUnoptimizedImage(feature.imageUrl)}
          // 화면 폭 전체를 덮는 전면 사진이다.
          sizes="100vw"
          className="object-cover"
          data-testid="home-hero-exhibition-image"
        />
      </div>
      {/* 사진 위 글자는 밝은 사진에서도 읽혀야 해서 아래쪽에만 어둡게 깐다. */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/25 to-transparent pt-32">
        <div
          className="public-container pb-10 text-white md:pb-16"
          data-testid="home-hero-exhibition-meta"
        >
          <p className="text-xs font-medium uppercase tracking-[0.08em] text-white/80">
            {feature.eyebrow}
          </p>
          <h2 className="mt-3 max-w-4xl text-[2.25rem] leading-[1.1] font-medium tracking-[-0.01em] text-white md:text-[3.75rem]">
            {feature.title}
          </h2>
          {feature.meta ? (
            <p className="mt-4 text-sm text-white/85 md:text-base">{feature.meta}</p>
          ) : null}
          <span className="mt-6 inline-flex border-b border-white/70 pb-1 text-sm font-medium uppercase tracking-[0.04em] text-white transition-colors group-hover:border-white">
            자세히 보기
          </span>
        </div>
      </div>
    </Link>
  );
}

/** 노출할 대상이 없을 때 — 같은 높이의 빈 면에 라벨만 남긴다(링크가 아니다). */
function HeroFeaturePlaceholder() {
  return (
    <div className={`relative bg-(--surface-muted) ${HERO_PHOTO_HEIGHT_CLASS}`}>
      <div
        className="public-container absolute inset-x-0 bottom-0 pb-10 md:pb-16"
        data-testid="home-hero-exhibition-meta"
      >
        <p className={eyebrowClass}>Latest Exhibition</p>
        <h2 className="mt-3 text-[2.25rem] leading-[1.1] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[3.75rem]">
          준비 중
        </h2>
      </div>
    </div>
  );
}

/**
 * 홈 히어로 — 서버 컴포넌트다.
 *
 * 화면을 가득 채우는 사진 한 장(지금은 노출 중인 전시)으로 시작하고, 그 아래에
 * 동아리 소개를 가운데 정렬로 둔다(매그넘 갤러리의 전면 사진 → 가운데 제목과 짧은 글).
 *
 * 클라이언트로 내려가는 것은 스크롤 진행도만 쓰는 `HeroParallax` 껍데기 하나뿐이라
 * LCP 이미지를 포함한 히어로 전체가 서버 HTML 로만 그려진다.
 */
export default function HeroShowcase({
  featuredExhibition,
  recentActivities,
}: HeroShowcaseProps) {
  const feature = featuredExhibition ? toExhibitionFeature(featuredExhibition) : null;
  const firstActivity = recentActivities[0];

  return (
    <HeroParallax className="relative" data-testid="home-hero">
      {feature ? <HeroFeaturePhoto feature={feature} /> : <HeroFeaturePlaceholder />}

      <div className="public-container pt-16 pb-4 text-center md:pt-24 md:pb-8">
        <p className={eyebrowClass}>Yonsei University Photography Club</p>
        <h1 className="mt-5 text-[3.25rem] leading-[1.05] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[4.5rem]">
          연영회
          <span className="mt-4 block text-lg leading-normal font-normal tracking-normal text-(--text-secondary) md:text-2xl">
            연세대학교 사진 동아리
          </span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-base leading-[1.8] text-(--text-muted) md:text-lg">
          1966년부터 이어온 연세대학교 중앙사진동아리 연영회입니다. 사진을 좋아하는
          대학생들이 정기 출사와 사진 세미나로 함께 배우고, 사진전과 프로젝트를 통해
          서로의 시선을 나눕니다.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link
            href="/archive/records"
            data-testid="home-cta-archive"
            className={buttonPrimaryClass}
          >
            활동 아카이브 보기
          </Link>
          <Link href="/about" data-testid="home-cta-about" className={buttonOutlineClass}>
            사진 동아리 활동 소개
          </Link>
          <Link
            href="/about/recruiting"
            data-testid="home-cta-recruiting"
            className={buttonOutlineClass}
          >
            신입 회원 모집 안내
          </Link>
        </div>

        <div className="mt-12 flex flex-wrap items-baseline justify-center gap-x-12 gap-y-4 text-sm">
          <p className="flex items-baseline gap-3">
            <span className={eyebrowClass}>Since</span>
            <span className="text-base font-medium text-(--text-primary)">1966</span>
          </p>
          {/*
            보여주는 활동이 곧 링크 대상이다. 공개된 활동이 없을 때는 갈 곳이 없으므로
            링크가 아닌 글자로 남긴다.
          */}
          {firstActivity ? (
            <Link
              href={`/archive/records/${firstActivity.id}`}
              data-testid={`home-hero-activity-card-${firstActivity.id}`}
              aria-label={`${firstActivity.title} 상세 보기`}
              className="group inline-flex min-h-11 items-baseline gap-3 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)"
            >
              <span className={eyebrowClass}>Recent Activity</span>
              <span className="text-base font-medium text-(--text-primary) underline decoration-1 underline-offset-[6px] group-hover:text-(--text-muted)">
                {firstActivity.title}
              </span>
            </Link>
          ) : (
            <p className="flex items-baseline gap-3">
              <span className={eyebrowClass}>Recent Activity</span>
              <span className="text-base text-(--text-muted)">활동 업데이트 예정</span>
            </p>
          )}
        </div>
      </div>
    </HeroParallax>
  );
}
