import { AppImage as Image } from "@/features/media/client/app-image";
import Link from "next/link";
import type { ReactNode } from "react";
import { shouldUseUnoptimizedImage } from "@/features/media/model/image-utils";
import {
  groupButtonLabelClass,
  sectionHeadingClass,
} from "@/app/(home)/_components/public-ui";

/*
  매그넘 갤러리식 사진 배치 두 가지 — 둘 다 서버 컴포넌트다.

  - ImageWithTextRow : 한쪽에 큰 사진, 다른 쪽에 작은 부제 + 제목 + 글 + 버튼.
                       행마다 좌우를 바꿔 쓴다.
  - PhotoCaptionCard : 테두리 없는 큰 사진과 그 아래 캡션. 격자에 늘어놓는다.

  카드에 상자(1px 테두리·그림자)를 두지 않는다. 사진과 사진 사이는 여백이 나눈다.
  카드 전체가 하나의 링크라서 aria-label 로 목적지를 알린다.
*/

type MediaLinkProps = {
  href: string;
  testId: string;
  ariaLabel: string;
  imageUrl: string;
  imageAlt: string;
  /** 표시 폭에 맞춘 next/image sizes — 호출부가 자기 격자 기준으로 계산해 넘긴다 */
  sizes: string;
  /** 목록의 LCP 사진(첫 장)만 true — 지연 로딩을 끄고 우선순위를 올린다 */
  isPriority?: boolean;
};

/** 사진 프레임. hover 시 사진만 프레임 안에서 살짝 커진다(감소 모드에서는 고정). */
function MediaFrame({
  imageUrl,
  imageAlt,
  sizes,
  isPriority,
  aspectClassName,
}: Pick<MediaLinkProps, "imageUrl" | "imageAlt" | "sizes" | "isPriority"> & {
  aspectClassName: string;
}) {
  return (
    <div
      className={`relative overflow-hidden bg-(--surface-muted) ${aspectClassName}`}
      data-image-skeleton
      suppressHydrationWarning
    >
      <Image
        src={imageUrl}
        alt={imageAlt}
        fill
        unoptimized={shouldUseUnoptimizedImage(imageUrl)}
        sizes={sizes}
        className="object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        loading={isPriority ? "eager" : "lazy"}
        fetchPriority={isPriority ? "high" : undefined}
      />
    </div>
  );
}

type ImageWithTextRowProps = MediaLinkProps & {
  /** landscape: 사진 58% · 글 나머지 / portrait(전시 포스터): 사진 38%(lg 34%) */
  orientation?: "landscape" | "portrait";
  /** true 면 데스크톱에서 사진이 오른쪽에 온다 */
  reverse?: boolean;
  /** 제목 위 작은 부제 (날짜 · 장소 등) */
  subtitle?: ReactNode;
  title: string;
  titleAs?: "h2" | "h3";
  /** 제목 아래 보조 정보 줄 (기간 · 조회수 등) */
  meta?: ReactNode;
  summary?: string;
  ctaLabel: string;
};

/*
  sizes 계산용 폭 — 호출부가 쓰는 값.
  landscape 사진은 컨테이너의 58%: ≥1440px 이면 1312 × 0.58 ≈ 761px,
  그 아래 md 이상은 (100vw - 거터) × 0.58 < 56vw, 모바일은 컨테이너 전체(100vw - 40px).
*/
export const ROW_LANDSCAPE_SIZES =
  "(min-width: 1440px) 761px, (min-width: 768px) 56vw, calc(100vw - 40px)";
/* portrait 사진은 md 38% · lg 34%: ≥1440px 이면 1312 × 0.34 ≈ 446px */
export const ROW_PORTRAIT_SIZES =
  "(min-width: 1440px) 446px, (min-width: 1024px) 34vw, (min-width: 768px) 38vw, calc(100vw - 40px)";

export function ImageWithTextRow({
  href,
  testId,
  ariaLabel,
  imageUrl,
  imageAlt,
  sizes,
  isPriority,
  orientation = "landscape",
  reverse = false,
  subtitle,
  title,
  titleAs: Title = "h3",
  meta,
  summary,
  ctaLabel,
}: ImageWithTextRowProps) {
  const isPortrait = orientation === "portrait";

  return (
    <Link
      href={href}
      className={`group flex flex-col gap-6 focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-(--text-primary) md:flex-row md:items-center md:gap-12 xl:gap-16 ${
        reverse ? "md:flex-row-reverse" : ""
      }`}
      data-testid={testId}
      aria-label={ariaLabel}
    >
      <div
        className={`w-full shrink-0 ${isPortrait ? "md:w-[38%] lg:w-[34%]" : "md:w-[58%]"}`}
      >
        <MediaFrame
          imageUrl={imageUrl}
          imageAlt={imageAlt}
          sizes={sizes}
          isPriority={isPriority}
          aspectClassName={isPortrait ? "aspect-[2/3]" : "aspect-[3/2]"}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start md:max-w-[34rem]">
        {subtitle ? (
          <p className="mb-3 text-sm font-medium text-(--text-muted) wrap-anywhere">
            {subtitle}
          </p>
        ) : null}
        <Title className={`wrap-anywhere ${sectionHeadingClass}`}>{title}</Title>
        {meta ? (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-(--text-muted) wrap-anywhere">
            {meta}
          </div>
        ) : null}
        {summary ? (
          <p className="mt-5 line-clamp-4 text-base text-(--text-secondary) wrap-anywhere">
            {summary}
          </p>
        ) : null}
        <span className={`mt-8 ${groupButtonLabelClass}`}>{ctaLabel}</span>
      </div>
    </Link>
  );
}

type PhotoCaptionCardProps = MediaLinkProps & {
  title: string;
  /** 사진 바로 아래 작은 줄 (날짜 · 조회수 등) */
  meta?: ReactNode;
  summary?: string;
  /** true 면 제목을 ② 소제목 대신 ③ 본문 크기(text-base)로 — 활동 기록 목록 격자 */
  compactTitle?: boolean;
};

export function PhotoCaptionCard({
  href,
  testId,
  ariaLabel,
  imageUrl,
  imageAlt,
  sizes,
  isPriority,
  title,
  meta,
  summary,
  compactTitle = false,
}: PhotoCaptionCardProps) {
  return (
    <Link
      href={href}
      className="group block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)"
      data-testid={testId}
      aria-label={ariaLabel}
    >
      <MediaFrame
        imageUrl={imageUrl}
        imageAlt={imageAlt}
        sizes={sizes}
        isPriority={isPriority}
        aspectClassName="aspect-[3/2]"
      />
      {meta ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-(--text-muted) wrap-anywhere">
          {meta}
        </div>
      ) : null}
      <h3
        className={`mt-2 wrap-anywhere underline-offset-4 group-hover:underline ${
          compactTitle
            ? "text-base font-medium text-(--text-primary)"
            : sectionHeadingClass
        }`}
      >
        {title}
      </h3>
      {summary ? (
        <p className="mt-2 line-clamp-2 text-base text-(--text-muted) wrap-anywhere">
          {summary}
        </p>
      ) : null}
    </Link>
  );
}
