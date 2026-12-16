import Image from "next/image";
import Link from "next/link";
import type { ApiActivity } from "@yonyoung/contracts";
import type { PublicHomeHero } from "@/features/public/model/home-hero";
import {
  toHeroFeature,
  type HeroFeature,
} from "@/features/public/model/home-hero-feature";
import { shouldUseUnoptimizedImage } from "@/features/media/images/image-utils";
import HeroParallax from "@/app/(home)/_components/hero-parallax";
import {
  buttonOutlineClass,
  buttonPrimaryClass,
  eyebrowClass,
} from "@/app/(home)/_components/public-ui";

type HeroShowcaseProps = {
  /** 사이트 설정으로 고른 히어로 (`getPublicHomeHero`) — 서버 캐시 안에서 이미 정해져 온다 */
  hero: PublicHomeHero;
  recentActivities: ApiActivity[];
};

/*
  전면 사진의 높이. 헤더 아래부터 화면 끝까지(데스크톱) — 모바일은 다음 내용이
  조금 보이도록 82svh 까지만 쓴다. 너무 낮은 화면에서 제목이 사진 밖으로 밀려나지
  않게 최소 높이를 둔다.
*/
const HERO_PHOTO_HEIGHT_CLASS =
  "h-[calc(82svh-var(--public-header-height-mobile))] min-h-[26rem] md:h-[calc(100svh-var(--public-header-height-desktop))] md:min-h-[34rem]";

/*
  포스터 띠의 포스터 높이. 폭은 포스터 비율이 정한다(세로 포스터라 높이보다 좁다).
  모바일은 다음 글이 보이도록 화면의 56%(최대 28rem), 데스크톱은 헤더와 위아래 여백을 뺀
  화면 높이(최대 40rem)다.
*/
const HERO_POSTER_HEIGHT_CLASS =
  "h-[min(56svh,28rem)] min-h-[18rem] md:h-[min(calc(100svh-var(--public-header-height-desktop)-8rem),40rem)] md:min-h-[24rem]";
/*
  포스터 표시 폭 = 높이 × 비율. 포스터 레이아웃은 가로/세로 1 이하에만 쓰고 보통은 2:3~4:5 라
  데스크톱은 40rem × 0.8 = 512px, 모바일은 28rem × 0.8 ≈ 360px 을 넘지 않는다.
*/
const HERO_POSTER_SIZES = "(min-width: 768px) 512px, 360px";
/** 원본 크기를 모르는 포스터(전시)의 프레임 비율 — DESIGN.md 의 전시 포스터 비율 */
const DEFAULT_POSTER_ASPECT = 2 / 3;
/** 히어로 제목 — 페이지의 h1(연영회)보다 먼저 나오므로 제목 요소가 아니라 문단으로 둔다 */
const HERO_TITLE_CLASS =
  "mt-3 text-[2.25rem] leading-[1.1] font-medium tracking-[-0.01em] wrap-anywhere md:text-[3.75rem]";

/*
  히어로 링크의 키보드 포커스 표시. 검정(안쪽 6px, 70%) 위에 흰 선(2~4px)을 겹친 두 색 띠라
  밝은 사진 · 어두운 사진 · 포스터 띠(라이트/다크) 어디서든 보인다. 링크를 덮는 사진이 링크의
  box-shadow 를 가리므로 링크 맨 위에 얹는 빈 요소에 그린다.
*/
function HeroFocusRing() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 group-focus-visible:ring-[6px] group-focus-visible:ring-black/70 group-focus-visible:ring-inset group-focus-visible:outline-2 group-focus-visible:-outline-offset-4 group-focus-visible:outline-white"
    />
  );
}

/** 가로 사진 — 헤더 아래 화면 전체를 덮는다. 패럴랙스로 사진만 천천히 내려간다. */
function HeroFeaturePhoto({
  feature,
  imageUrl,
}: {
  feature: HeroFeature;
  imageUrl: string;
}) {
  return (
    <Link
      href={feature.href}
      className={`group relative block overflow-hidden bg-(--surface-muted) focus-visible:outline-none ${HERO_PHOTO_HEIGHT_CLASS}`}
      data-testid={feature.testIds.link}
      data-hero-layout="cover"
      aria-label={`${feature.title} 상세 보기`}
    >
      {/* 패럴랙스로 사진이 최대 110px 내려가므로 프레임 위로 그만큼 더 잡아 둔다(globals.css). */}
      <div
        className="hero-parallax-image absolute inset-x-0 -top-[110px] bottom-0"
        data-image-skeleton
        suppressHydrationWarning
      >
        <Image
          src={imageUrl}
          alt={feature.imageAlt}
          fill
          priority
          fetchPriority="high"
          unoptimized={shouldUseUnoptimizedImage(imageUrl)}
          // 화면 폭 전체를 덮는 전면 사진이다.
          sizes="100vw"
          className="object-cover"
          data-testid={feature.testIds.image}
        />
      </div>
      {/*
        사진 위 글자는 밝은 사진에서도 읽혀야 해서 아래쪽만 어둡게 깐다. 글자 뒤는 검정 55~75%로
        고정하고 그 위 8rem 에서만 투명해진다 — 제목이 몇 줄이든 작은 글자(분류 · 기간)가 흐려지는
        구간에 걸리지 않는다. 흰 사진 위에서도 흰 글자 대비가 4.5:1 이상이다(55% 일 때 약 4.7:1).
      */}
      <div className="absolute inset-x-0 bottom-0">
        <div aria-hidden className="h-32 bg-gradient-to-t from-black/55 to-transparent" />
        <div
          className="bg-gradient-to-t from-black/75 to-black/55"
          data-testid={feature.testIds.meta}
        >
          <div className="public-container pb-10 text-white md:pb-16">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-white">
              {feature.eyebrow}
            </p>
            <p className={`max-w-4xl text-white ${HERO_TITLE_CLASS}`}>{feature.title}</p>
            {feature.meta ? (
              <p className="mt-4 text-sm text-white wrap-anywhere md:text-base">
                {feature.meta}
              </p>
            ) : null}
            <span className="mt-6 inline-flex border-b border-white/70 pb-1 text-sm font-medium uppercase tracking-[0.04em] text-white transition-colors group-hover:border-white">
              자세히 보기
            </span>
          </div>
        </div>
      </div>
      <HeroFocusRing />
    </Link>
  );
}

/**
 * 세로 포스터 — 화면 폭 띠 위에 포스터 전체와 글을 나란히 둔다(모바일은 위아래).
 *
 * 포스터를 화면에 맞춰 덮으면 가운데 가는 띠만 남으므로 자르지 않는다. 원본 크기를 모르면
 * 2:3 프레임에 `object-contain` 으로 넣어, 비율이 조금 달라도 잘리지 않고 남는 자리는 띠와
 * 같은 바탕이 된다. 포스터는 움직이지 않는다(패럴랙스는 가로 사진에만).
 */
function HeroFeaturePoster({ feature }: { feature: HeroFeature }) {
  return (
    <Link
      href={feature.href}
      className="group relative block bg-(--bg-secondary) focus-visible:outline-none"
      data-testid={feature.testIds.link}
      data-hero-layout="poster"
      aria-label={`${feature.title} 상세 보기`}
    >
      <div className="public-container flex flex-col items-center gap-8 py-10 md:flex-row md:gap-12 md:py-16 xl:gap-16">
        <div
          className={`relative max-w-full shrink-0 ${HERO_POSTER_HEIGHT_CLASS}`}
          style={{ aspectRatio: feature.aspectRatio ?? DEFAULT_POSTER_ASPECT }}
          // 로딩 스켈레톤은 사진이 있을 때만 깐다. 자리 표시 문구를 덮으면 안 된다.
          {...(feature.imageUrl ? { "data-image-skeleton": "" } : {})}
          suppressHydrationWarning
        >
          {feature.imageUrl ? (
            <Image
              src={feature.imageUrl}
              alt={feature.imageAlt}
              fill
              priority
              fetchPriority="high"
              unoptimized={shouldUseUnoptimizedImage(feature.imageUrl)}
              sizes={HERO_POSTER_SIZES}
              className="object-contain"
              data-testid={feature.testIds.image}
            />
          ) : (
            <span className="flex h-full items-center justify-center bg-(--surface-muted) p-6 text-center text-sm text-(--text-muted)">
              포스터 준비 중
            </span>
          )}
        </div>
        <div className="w-full min-w-0 md:max-w-2xl" data-testid={feature.testIds.meta}>
          <p className={eyebrowClass}>{feature.eyebrow}</p>
          <p className={`text-(--text-primary) ${HERO_TITLE_CLASS}`}>{feature.title}</p>
          {feature.meta ? (
            <p className="mt-4 text-sm tabular-nums text-(--text-muted) wrap-anywhere md:text-base">
              {feature.meta}
            </p>
          ) : null}
          <span className="mt-8 inline-flex border-b border-(--text-primary) pb-1 text-sm font-medium uppercase tracking-[0.04em] text-(--text-primary) transition-colors group-hover:text-(--text-muted)">
            자세히 보기
          </span>
        </div>
      </div>
      <HeroFocusRing />
    </Link>
  );
}

function HeroFeatureView({ feature }: { feature: HeroFeature }) {
  return feature.layout === "cover" && feature.imageUrl ? (
    <HeroFeaturePhoto feature={feature} imageUrl={feature.imageUrl} />
  ) : (
    <HeroFeaturePoster feature={feature} />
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
        <p className={eyebrowClass}>Exhibition</p>
        <p className={`text-(--text-primary) ${HERO_TITLE_CLASS}`}>준비 중</p>
      </div>
    </div>
  );
}

/**
 * 홈 히어로 — 서버 컴포넌트다.
 *
 * 사이트 설정으로 고른 대상(전시 · 활동 · 졸업스냅) 한 장으로 시작하고, 그 아래에
 * 동아리 소개를 가운데 정렬로 둔다(매그넘 갤러리의 전면 사진 → 가운데 제목과 짧은 글).
 *
 * 클라이언트로 내려가는 것은 스크롤 진행도만 쓰는 `HeroParallax` 껍데기 하나뿐이라
 * LCP 이미지를 포함한 히어로 전체가 서버 HTML 로만 그려진다.
 */
export default function HeroShowcase({ hero, recentActivities }: HeroShowcaseProps) {
  const feature = toHeroFeature(hero);
  const firstActivity = recentActivities[0];

  return (
    <HeroParallax className="relative" data-testid="home-hero">
      {feature ? <HeroFeatureView feature={feature} /> : <HeroFeaturePlaceholder />}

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
              <span className="min-w-0 text-base font-medium text-(--text-primary) wrap-anywhere underline decoration-1 underline-offset-[6px] group-hover:text-(--text-muted)">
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
