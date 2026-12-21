import { AppImage as Image } from "@/features/media/client/app-image";
import Link from "next/link";
import type { CSSProperties } from "react";
import type { ApiActivity } from "@yonyoung/contracts";
import type { ImageDimensions } from "@/features/media/model/parse-image-dimensions";
import type { PublicHomeHero } from "@/features/public/model/home-hero";
import {
  toHeroFeatures,
  type HeroFeature,
} from "@/features/public/model/home-hero-feature";
import { shouldUseUnoptimizedImage } from "@/features/media/model/image-utils";
import HeroParallax from "@/app/(home)/_components/hero-parallax";
import HeroCarousel from "@/app/(home)/_components/hero-carousel";
import {
  buttonOutlineClass,
  buttonPrimaryClass,
  eyebrowClass,
  pageTitleClass,
  subheadingTypeClass,
  titleTypeClass,
} from "@/app/(home)/_components/public-ui";

type HeroShowcaseProps = {
  /** 사이트 설정으로 고른 히어로 (`getPublicHomeHero`) — 서버 캐시 안에서 이미 정해져 온다 */
  hero: PublicHomeHero;
  /**
   * 전시 포스터의 원본 크기 — 서버가 캐시된 읽기로 넘긴다(`getHeroExhibitions` 순서).
   * 전시가 아니면 빈 목록, 읽지 못한 포스터는 null
   */
  exhibitionPosterDimensions: ReadonlyArray<ImageDimensions | null>;
  recentActivities: ApiActivity[];
};

/*
  히어로 띠의 높이. 헤더 아래 화면 높이의 86% 라서 첫 화면 아래쪽에 다음 내용(흰 바탕)이
  조금 보인다. 가로 사진 · 포스터 · 빈 면 모두 같은 원칙이다. 너무 낮은 화면에서 제목이
  사진 밖으로 밀려나지 않게 최소 높이를 둔다.

  높이가 아니라 최소 높이로 둔다. 혼자일 때는 안이 모두 절대 위치라 그 높이 그대로고, 포스터와
  섞여 넘길 때(`HeroCarousel` 의 한 칸 grid)는 더 긴 포스터 장에 맞춰 늘어나 칸을 다 채운다 —
  고정 높이면 사진 장 아래가 비어 밑에 깔린 장이 비친다.
*/
const HERO_PHOTO_HEIGHT_CLASS =
  "min-h-[max(26rem,calc((100svh-var(--public-header-height-mobile))*0.86))] md:min-h-[max(34rem,calc((100svh-var(--public-header-height-desktop))*0.86))]";

/*
  포스터 띠. 포스터가 띠 높이의 대부분을 차지하도록 위아래 여백만 남기고 채운다. 띠 높이
  (--hero-band-h)는 최소 높이라 글이 길면 띠가 늘어난다 — 글이 띠 밖으로 넘치지 않는다.

  - 가로로 긴 화면(md 이상 · landscape): 포스터와 글을 나란히. 포스터 높이 = 띠 - 위아래 여백
    (최대 56rem), 폭은 포스터 비율이 정하되 글 칸이 최소 18rem 남도록 막는다(그보다 넓은 포스터는
    폭에 맞춰 낮아진다). 글 칸이 좁아지면 제목이 한 글자씩 줄바꿈되기 때문이다. 포스터 칸 폭의
    상한 100% - 21.5rem = 글 칸 최소 18rem + 가장 넓은 간격(xl:gap-14 = 3.5rem).
  - 그 밖(모바일 · 세로 태블릿): 포스터 아래에 글을 두고 글이 쓰고 남은 높이를 포스터가 채운다.
    세로 태블릿에서 나란히 두면 가로 포스터가 글 칸 몫을 뺀 좁은 폭에 맞춰 아주 작아진다.
*/
const HERO_POSTER_BAND_CLASS =
  "[--hero-band-h:calc((100svh-var(--public-header-height-mobile))*0.86)] md:[--hero-band-h:max(30rem,calc((100svh-var(--public-header-height-desktop))*0.86))] min-h-(--hero-band-h)";
/**
 * 포스터 표시 폭(`sizes`). 위 띠 규칙을 그대로 옮긴 상한이다(svh 대신 그보다 큰 vh).
 * - 나란히: min(비율 × 포스터 높이, 컨테이너 폭 - 21.5rem). 포스터 높이 = 띠 - 4rem 을 26~56rem 으로
 *   막은 것(띠 = max(30rem, 0.86 × (100vh - 80px)))이다. 컨테이너 폭은 public-container 를 따라
 *   1280px 이상에서 min(100vw - 128px, 1312px), 그 아래 md 에서 100vw - 80px 이다.
 * - 위아래: min(컨테이너 폭, 비율 × 포스터 칸 높이). 포스터 칸 높이 = 띠 - 위아래 여백 - 간격 - 글
 *   (글은 한 줄 제목일 때의 최소 8rem 으로 잡아 실제보다 조금 크다)이고 최소 14rem 이다.
 *   모바일은 3rem + 1.25rem + 8rem = 12.25rem, md 는 4rem + 2.5rem + 8rem = 14.5rem 을 뺀다.
 */
const heroPosterSizes = (aspect: number) => {
  const a = Number(aspect.toFixed(4));
  const rowPosterWidth = `${a} * clamp(26rem, 86vh - 68.8px - 4rem, 56rem)`;
  return [
    `(min-width: 1280px) and (orientation: landscape) min(${rowPosterWidth}, 100vw - 128px - 21.5rem, 1312px - 21.5rem)`,
    `(min-width: 768px) and (orientation: landscape) min(${rowPosterWidth}, 100vw - 80px - 21.5rem)`,
    `(min-width: 768px) min(100vw - 80px, ${a} * max(14rem, max(30rem, 86vh - 68.8px) - 14.5rem))`,
    `min(100vw - 40px, ${a} * max(14rem, 86vh - 61.92px - 12.25rem))`,
  ].join(", ");
};
/** 원본 크기를 모르는 포스터(전시)의 프레임 비율 — DESIGN.md 의 전시 포스터 비율 */
const DEFAULT_POSTER_ASPECT = 2 / 3;
/** 히어로 제목 — 페이지의 h1(연영회)보다 먼저 나오므로 제목 요소가 아니라 문단으로 둔다 */
const HERO_TITLE_CLASS = `mt-3 wrap-anywhere ${titleTypeClass}`;
/** 포스터 옆 제목 — 포스터가 띠를 채우도록 가로 사진 위 제목(①)보다 한 단계 작은 ② 로 둔다 */
const HERO_POSTER_TITLE_CLASS = `mt-2 wrap-anywhere ${subheadingTypeClass}`;

/** 새 장이 들어올 때 글 줄마다 시차를 두는 순번(globals.css 의 `--hero-line`) */
const heroLineStyle = (index: number) => ({ "--hero-line": index }) as CSSProperties;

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

/**
 * 가로 사진 — 헤더 아래 화면 폭 전체를 띠 높이만큼 덮는다. 패럴랙스로 사진만 천천히 내려간다.
 *
 * 사진을 감싼 `data-hero-poster` 는 포스터와 같은 자리 표시다. 여러 장을 넘길 때(`HeroCarousel`)
 * 받을 차례가 아닌 장의 사진을 받지 않고, 새 장이 들어올 때 살짝 큰 상태에서 가라앉는다.
 */
function HeroFeaturePhoto({
  feature,
  imageUrl,
  imagePriority,
}: {
  feature: HeroFeature;
  imageUrl: string;
  imagePriority: boolean;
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
        <div className="absolute inset-0" data-hero-poster>
          <Image
            src={imageUrl}
            alt={feature.imageAlt}
            fill
            priority={imagePriority}
            fetchPriority={imagePriority ? "high" : undefined}
            loading={imagePriority ? undefined : "lazy"}
            unoptimized={shouldUseUnoptimizedImage(imageUrl)}
            // 화면 폭 전체를 덮는 전면 사진이다.
            sizes="100vw"
            className="object-cover"
            data-testid={feature.testIds.image}
          />
        </div>
      </div>
      {/*
        사진 위 글자는 밝은 사진에서도 읽혀야 해서 아래쪽만 어둡게 깐다. 글자가 놓이는 자리(위
        여백 8rem 아래)는 검정 55~75%로 고정하고 그 위 8rem 에서만 투명해진다 — 제목이 몇 줄이든
        작은 글자(분류 · 기간)가 흐려지는 구간에 걸리지 않는다. 흰 사진 위에서도 흰 글자 대비가
        4.5:1 이상이다(55% 일 때 약 4.7:1). 한 요소의 그라데이션이라 층 사이 이음선이 생기지 않는다.
      */}
      <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.75),rgb(0_0_0/0.55)_calc(100%_-_8rem),transparent)] pt-32">
        <div
          className="public-container pb-10 text-white md:pb-16"
          data-testid={feature.testIds.meta}
        >
          <p className="text-sm font-medium uppercase tracking-[0.08em] text-white">
            {feature.eyebrow}
          </p>
          <p className={`max-w-4xl text-white ${HERO_TITLE_CLASS}`}>{feature.title}</p>
          {feature.meta ? (
            <p className="mt-4 text-sm text-white wrap-anywhere">{feature.meta}</p>
          ) : null}
          <span className="mt-6 inline-flex border-b border-white/70 pb-1 text-sm font-medium uppercase tracking-[0.04em] text-white transition-colors group-hover:border-white">
            자세히 보기
          </span>
        </div>
      </div>
      <HeroFocusRing />
    </Link>
  );
}

/**
 * 포스터 — 화면 폭 띠 위에 포스터 전체와 글을 나란히 둔다(모바일 · 세로 태블릿은 위아래).
 *
 * 포스터를 화면에 맞춰 덮으면 가운데 가는 띠만 남으므로 자르지 않는다(가로 포스터도). 틀은
 * 원본 비율이고, 원본 크기를 모르면 2:3 틀에 `object-contain` 으로 넣어 비율이 조금 달라도
 * 잘리지 않고 남는 자리는 띠와 같은 바탕이 된다. 포스터는 움직이지 않는다(패럴랙스는 가로 사진에만).
 *
 * `data-hero-poster` · `data-hero-line` 은 여러 전시를 넘길 때(`HeroCarousel`) 새 장이 들어오는
 * 애니메이션이 잡는 자리다. 한 장일 때는 아무 일도 하지 않는다.
 */
function HeroFeaturePoster({
  feature,
  imagePriority,
}: {
  feature: HeroFeature;
  imagePriority: boolean;
}) {
  const aspect = feature.aspectRatio ?? DEFAULT_POSTER_ASPECT;

  return (
    <Link
      href={feature.href}
      className={`group relative flex flex-col overflow-hidden bg-(--bg-secondary) focus-visible:outline-none ${HERO_POSTER_BAND_CLASS}`}
      data-testid={feature.testIds.link}
      data-hero-layout="poster"
      aria-label={`${feature.title} 상세 보기`}
    >
      {/*
        띠 전체를 같은 포스터로 흐리게 덮는다. 포스터 장이 전면 사진 장보다 그려지는 면적이 작으면,
        뒤에 전면 사진 장이 넘어올 때 브라우저가 그 사진을 새 LCP 로 잡는다(수십 초 뒤). 띠를 덮는
        이 층 덕분에 첫 장이 계속 가장 큰 요소로 남는다. 포스터와 같은 src · sizes 라 같은 변환
        이미지를 골라 한 번만 받는다. 바탕색을 80% 덮어 글 대비는 바탕 위와 거의 같다.
      */}
      {feature.imageUrl ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden"
          data-image-skeleton=""
          data-hero-backdrop
          suppressHydrationWarning
        >
          <Image
            src={feature.imageUrl}
            alt=""
            fill
            priority={imagePriority}
            fetchPriority={imagePriority ? "high" : undefined}
            loading={imagePriority ? undefined : "lazy"}
            unoptimized={shouldUseUnoptimizedImage(feature.imageUrl)}
            sizes={heroPosterSizes(aspect)}
            className="scale-110 object-cover blur-2xl"
          />
          <div className="absolute inset-0 bg-(--bg-secondary)/80" />
        </div>
      ) : null}
      <div className="public-container relative flex w-full flex-1 flex-col items-center gap-5 py-6 md:gap-10 md:py-8 md:landscape:flex-row xl:gap-14">
        {/*
          바깥 칸이 포스터 자리를 잡고(위아래: 글이 쓰고 남은 높이 전체, 나란히: 포스터 높이 × 비율과
          글 칸 몫을 뺀 폭 중 작은 폭의 포스터 비율 상자), 안쪽 칸이 바깥 칸 안에 들어가는 가장 큰
          포스터 비율 상자로 위(가로로는 가운데)에 놓인다(컨테이너 단위 cqw · cqh). 크기 컨테이너는
          바깥 칸을 덮는 절대 위치 층이다 — flex 로 늘어난 바깥 칸 자신을 컨테이너로 두면 Chromium
          이 cqh 를 0 으로 잡는다.
        */}
        <div
          className="relative min-h-[14rem] w-full flex-1 md:landscape:min-h-0 md:landscape:w-[min(calc(min(56rem,calc(var(--hero-band-h)-4rem))*var(--hero-poster-aspect)),calc(100%-21.5rem))] md:landscape:flex-none md:landscape:aspect-(--hero-poster-aspect)"
          style={{ "--hero-poster-aspect": aspect } as CSSProperties}
        >
          <div className="absolute inset-0 [container-type:size]">
            <div
              className="absolute inset-x-0 top-0 mx-auto h-[min(100cqh,calc(100cqw/var(--hero-poster-aspect)))] w-[min(100cqw,calc(100cqh*var(--hero-poster-aspect)))]"
              // 로딩 스켈레톤은 사진이 있을 때만 깐다. 자리 표시 문구를 덮으면 안 된다.
              {...(feature.imageUrl ? { "data-image-skeleton": "" } : {})}
              data-hero-poster
              suppressHydrationWarning
            >
              {feature.imageUrl ? (
                <Image
                  src={feature.imageUrl}
                  alt={feature.imageAlt}
                  fill
                  // 여러 장을 넘길 때는 첫 장만 LCP 다. 나머지는 lazy 로 두고 HeroCarousel 이
                  // 받을 차례가 된 장만 그리게 한다(그 전에는 CSS 가 숨겨 받지 않는다).
                  priority={imagePriority}
                  fetchPriority={imagePriority ? "high" : undefined}
                  loading={imagePriority ? undefined : "lazy"}
                  unoptimized={shouldUseUnoptimizedImage(feature.imageUrl)}
                  sizes={heroPosterSizes(aspect)}
                  className="object-contain"
                  data-testid={feature.testIds.image}
                />
              ) : (
                <span className="flex h-full items-center justify-center bg-(--surface-muted) p-6 text-center text-sm text-(--text-muted)">
                  포스터 준비 중
                </span>
              )}
            </div>
          </div>
        </div>
        <div
          className="w-full min-w-0 md:landscape:max-w-md"
          data-testid={feature.testIds.meta}
        >
          <p className={eyebrowClass} data-hero-line style={heroLineStyle(0)}>
            {feature.eyebrow}
          </p>
          <p
            className={`text-(--text-primary) ${HERO_POSTER_TITLE_CLASS}`}
            data-hero-line
            style={heroLineStyle(1)}
          >
            {feature.title}
          </p>
          {feature.meta ? (
            <p
              className="mt-3 text-sm tabular-nums text-(--text-muted) wrap-anywhere"
              data-hero-line
              style={heroLineStyle(2)}
            >
              {feature.meta}
            </p>
          ) : null}
          <span
            data-hero-line
            style={heroLineStyle(3)}
            className="mt-5 inline-flex border-b border-(--text-primary) pb-1 text-sm font-medium uppercase tracking-[0.04em] text-(--text-primary) transition-colors group-hover:text-(--text-muted) md:mt-6"
          >
            자세히 보기
          </span>
        </div>
      </div>
      <HeroFocusRing />
    </Link>
  );
}

function HeroFeatureView({
  feature,
  imagePriority = true,
}: {
  feature: HeroFeature;
  /** LCP 이미지인지. 여러 장을 넘길 때 첫 장 밖은 false */
  imagePriority?: boolean;
}) {
  return feature.layout === "cover" && feature.imageUrl ? (
    <HeroFeaturePhoto
      feature={feature}
      imageUrl={feature.imageUrl}
      imagePriority={imagePriority}
    />
  ) : (
    <HeroFeaturePoster feature={feature} imagePriority={imagePriority} />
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
 * 여러 장(고른 전시 여럿, 또는 직접 고른 전시 · 활동 · 졸업스냅)이면 `HeroCarousel` 이 차례로
 * 넘긴다. 전면 사진 장과 포스터 장이 섞여도 한 칸에 겹쳐 가장 긴 장의 높이를 함께 쓴다.
 *
 * 클라이언트로 내려가는 것은 스크롤 진행도만 쓰는 `HeroParallax` 껍데기와, 여러 장일 때 어느
 * 장을 보일지만 정하는 `HeroCarousel` 껍데기뿐이다. 장마다의 내용은 서버가 그려 넘기므로
 * LCP 이미지를 포함한 첫 장은 서버 HTML 로 그려진다.
 */
export default function HeroShowcase({
  hero,
  exhibitionPosterDimensions,
  recentActivities,
}: HeroShowcaseProps) {
  const features = toHeroFeatures(hero, exhibitionPosterDimensions);
  const firstActivity = recentActivities[0];

  return (
    <HeroParallax className="relative" data-testid="home-hero">
      {features.length > 1 ? (
        <HeroCarousel
          titles={features.map((feature) => feature.title)}
          slides={features.map((feature, index) => (
            <HeroFeatureView
              key={feature.href}
              feature={feature}
              imagePriority={index === 0}
            />
          ))}
        />
      ) : features[0] ? (
        <HeroFeatureView feature={features[0]} />
      ) : (
        <HeroFeaturePlaceholder />
      )}

      <div className="public-container pt-16 pb-4 text-center md:pt-24 md:pb-8">
        <p className={eyebrowClass}>Yonsei University Photography Club</p>
        <h1 className={`mt-5 ${pageTitleClass}`}>연영회</h1>
        <p className="mx-auto mt-6 max-w-2xl text-base text-(--text-muted)">
          1966년부터 이어온 연세대학교 중앙사진동아리 연영회입니다.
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
