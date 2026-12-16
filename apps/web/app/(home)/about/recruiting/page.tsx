import type { Metadata } from "next";
import Link from "next/link";
import { getImageProps } from "next/image";
import { Suspense } from "react";
import { connection } from "next/server";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import { getPublicCurrentRecruitingPlan } from "@/features/public/services/public-read-service";
import {
  HIGH_CONTRAST_RICH_TEXT_CLASS_NAMES,
  RichTextContent,
} from "@/features/media/rich-text/rich-text-content";
import { shouldUseUnoptimizedImage } from "@/features/media/images/image-utils";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";
import EditorialSection from "@/app/(home)/_components/editorial-section";
import { eyebrowClass } from "@/app/(home)/_components/public-ui";

/**
 * 홍보 이미지 한 칸의 표시 폭. 본문은 lg 이상에서 12칸 격자(gap-10)의 오른쪽 8칸이다.
 * ≥1440px: 한 칸 (1312 - 11 × 40) / 12 ≈ 72.7px → 8칸 72.7 × 8 + 7 × 40 ≈ 861px,
 * 그 안을 2열(gap-6)로 나누면 (861 - 24) / 2 ≈ 419px. lg ~ 1439px 은 같은 계산이 화면의 30% 미만이다.
 * lg 미만은 본문이 컨테이너 전체라 sm 이상 2열이면 화면의 50% 미만이다.
 */
const PROMOTION_IMAGE_SIZES =
  "(min-width: 1440px) 419px, (min-width: 1024px) 30vw, (min-width: 640px) 50vw, 100vw";

/**
 * 홍보 이미지는 원본 비율 그대로(`h-auto`) 보여야 해서 next/image 의 `fill` 로 바꿀 수 없다.
 * 대신 같은 전역 로더로 `srcSet` 만 받아 `<img>` 에 붙여 원본 대신 표시 폭에 맞는 변환본을 받는다.
 */
const buildPromotionImageProps = (imageUrl: string) => {
  const { src, srcSet, sizes } = getImageProps({
    src: imageUrl,
    alt: "",
    fill: true,
    sizes: PROMOTION_IMAGE_SIZES,
    unoptimized: shouldUseUnoptimizedImage(imageUrl),
  }).props;

  return { src, srcSet, sizes };
};

const qualificationItems = [
  "사진에 대한 열정과 관심이 있는 분",
  "정기 활동 참여가 가능한 분",
  "1년 동안 사진을 정말로 즐기실 분",
];

const applicationSteps = [
  {
    title: "지원서 작성",
    description: "지원서를 작성하여 제출해주세요.",
  },
  {
    title: "면접",
    description: "지원서 검토 후 면접을 진행합니다.",
  },
  {
    title: "합격 통보",
    description: "합격자에게 개별적으로 연락드립니다.",
  },
];

export const metadata: Metadata = createPageMetadata(PAGE_SEO.recruiting);

const koreanDateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Seoul",
});

const formatKoreanDateTime = (timestampMs: number): string => {
  return koreanDateTimeFormatter.format(timestampMs);
};

type RecruitingStatus = "upcoming" | "open" | "closed";

const readRecruitingStatus = (
  nowTimestampMs: number,
  startAt: number,
  endAt: number,
): RecruitingStatus => {
  if (nowTimestampMs < startAt) {
    return "upcoming";
  }
  if (nowTimestampMs > endAt) {
    return "closed";
  }
  return "open";
};

const STATUS_BADGE_CLASS =
  "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium";

/*
  상태 칩은 무채색으로만 구분한다 — 사이트에서 색은 사진만 가진다.
  모집중만 채움(가장 알려야 할 상태), 예정은 테두리, 마감은 흐린 글자.
  예전 원시 팔레트(blue/emerald/slate)는 다크 모드 대응이 없어 칩이 깨졌다.
*/
const RECRUITING_STATUS_META: Record<
  RecruitingStatus,
  { label: string; className: string }
> = {
  upcoming: {
    label: "모집 예정",
    className: "border-(--text-primary) text-(--text-primary)",
  },
  open: {
    label: "모집중",
    className: "border-(--accent) bg-(--accent) text-(--accent-foreground)",
  },
  closed: {
    label: "모집 마감",
    className: "border-(--surface-border) text-(--text-muted)",
  },
};

/**
 * 모집 상태 배지 — 이 페이지에서 요청 시각이 필요한 **유일한** 조각이다.
 *
 * 예전에는 페이지 최상단에서 `await headers()` 를 불러 라우트 전체를 요청 시점
 * 렌더로 만들었다. 그러면 제목·모집 안내·지원 자격·지원 방법처럼 완전히 정적인
 * 부분까지 셸 밖으로 밀려나고, 그 자리를 라우트 그룹 공용 `loading.tsx`(홈 모양
 * 스켈레톤)가 대신 채웠다 — 리크루팅 페이지인데 홈 스켈레톤이 보였다.
 *
 * "지금"이 필요한 곳만 이 컴포넌트로 좁혀서, 나머지는 전부 App Shell 에 남긴다.
 */
async function RecruitingStatusBadge({
  startAt,
  endAt,
}: {
  startAt: number;
  endAt: number;
}) {
  // 요청 시점 렌더로 확정한다. `Date.now()` 를 읽는 근거가 이 한 줄이다.
  // `headers()` 는 Partial Prefetching 의 세션 App Shell 프리렌더에서 값이 풀려
  // 그 뒤의 `Date.now()` 가 프리렌더 중에 실행된다. `connection()` 은 실제 요청까지 멈춘다.
  await connection();
  const status = readRecruitingStatus(
    // 서버 컴포넌트이고 위에서 동적 렌더링으로 확정됐으므로 요청 시각을 읽는 것이
    // 맞다. 클라이언트 렌더 규칙을 보는 react-hooks/purity 는 여기에 해당하지 않는다.
    // eslint-disable-next-line react-hooks/purity
    Date.now(),
    startAt,
    endAt,
  );
  const meta = RECRUITING_STATUS_META[status];

  return <span className={`${STATUS_BADGE_CLASS} ${meta.className}`}>{meta.label}</span>;
}

/**
 * 마감 뒤에 들어온 지원 희망자가 막다른 길에 서지 않도록 다음 모집 시기와 소식 채널을 알려 준다.
 * 배지와 같은 이유로 요청 시각이 필요해 따로 스트리밍한다.
 */
async function RecruitingClosedNotice({ endAt }: { endAt: number }) {
  await connection();
  // eslint-disable-next-line react-hooks/purity -- RecruitingStatusBadge 와 같은 근거
  if (Date.now() <= endAt) {
    return null;
  }

  return (
    <p
      className="bg-(--surface-muted) px-5 py-4 text-sm leading-[1.7] text-(--text-primary)"
      data-testid="about-recruiting-closed-notice"
    >
      이번 모집은 마감되었습니다. 다음 신입 회원 모집은 3월에 진행하며, 일정은{" "}
      <Link href="/linktree" className="font-medium underline underline-offset-4">
        연영회 공식 채널
      </Link>
      에서 가장 먼저 안내합니다.
    </p>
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

export default async function RecruitingPage() {
  const currentRecruitingPlan = await getPublicCurrentRecruitingPlan();

  return (
    <div className="min-h-screen bg-(--bg-primary)" data-testid="about-recruiting-page">
      <JsonLd
        data={buildSectionPageJsonLd(resolveSiteUrl(), "WebPage", PAGE_SEO.recruiting, [
          { name: "소개", path: "/about" },
          { name: "신입 회원 모집", path: "/about/recruiting" },
        ])}
      />
      <div className="public-container pb-16 md:pb-24">
        <PageTitleHero
          eyebrow="Recruiting"
          title="연영회 신입 회원 모집"
          description="연세대학교 중앙사진동아리 연영회 리크루팅 안내"
        />

        <EditorialSection eyebrow="Overview" title="모집 안내">
          <p className="text-base leading-[1.8] text-(--text-secondary) md:text-lg">
            연영회는 연 1회, 3월 중 리크루팅을 실시합니다.
          </p>
        </EditorialSection>

        <EditorialSection
          eyebrow="This Year"
          title="올해 모집 계획"
          data-testid="about-recruiting-plan"
        >
          {currentRecruitingPlan ? (
            <article className="space-y-6">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-[1.375rem] leading-[1.3] font-medium text-(--text-primary)">
                  {currentRecruitingPlan.title}
                </h3>
                <Suspense
                  fallback={
                    <span
                      className={`${STATUS_BADGE_CLASS} border-(--surface-border) text-transparent`}
                      aria-hidden="true"
                    >
                      모집 상태
                    </span>
                  }
                >
                  <RecruitingStatusBadge
                    startAt={currentRecruitingPlan.recruitmentStartAt}
                    endAt={currentRecruitingPlan.recruitmentEndAt}
                  />
                </Suspense>
              </div>

              <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-(--text-muted)">
                <span className={eyebrowClass}>Period</span>
                <span className="tabular-nums">
                  {formatKoreanDateTime(currentRecruitingPlan.recruitmentStartAt)} ~{" "}
                  {formatKoreanDateTime(currentRecruitingPlan.recruitmentEndAt)}
                </span>
              </p>

              <Suspense fallback={null}>
                <RecruitingClosedNotice endAt={currentRecruitingPlan.recruitmentEndAt} />
              </Suspense>

              <RichTextContent
                html={currentRecruitingPlan.content}
                className={`${HIGH_CONTRAST_RICH_TEXT_CLASS_NAMES} recruiting-rich-text-contrast`}
              />

              {currentRecruitingPlan.promotionImageUrls.length > 0 ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  {currentRecruitingPlan.promotionImageUrls.map((imageUrl, index) => (
                    <div
                      key={`${imageUrl}-${index + 1}`}
                      className="overflow-hidden bg-(--surface-muted)"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        {...buildPromotionImageProps(imageUrl)}
                        alt={`모집 홍보 이미지 ${index + 1}`}
                        className="block h-auto w-full"
                        loading="lazy"
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </article>
          ) : (
            <p
              className="text-base text-(--text-muted)"
              data-testid="about-recruiting-plan-empty"
            >
              올해 모집 계획 준비 중입니다.
            </p>
          )}
        </EditorialSection>

        <EditorialSection eyebrow="Who Can Apply" title="지원 자격">
          <ul className="space-y-3 text-base leading-[1.7] text-(--text-secondary)">
            {qualificationItems.map((item) => (
              <li key={item} className="flex gap-3">
                <span aria-hidden="true" className="text-(--text-muted)">
                  —
                </span>
                {item}
              </li>
            ))}
          </ul>
        </EditorialSection>

        <EditorialSection eyebrow="How to Apply" title="지원 방법">
          <ol className="grid gap-10 md:grid-cols-3" data-testid="about-recruiting-steps">
            {applicationSteps.map((step, index) => (
              <li key={step.title}>
                <p className={eyebrowClass}>Step {String(index + 1).padStart(2, "0")}</p>
                <h3 className="mt-3 text-[1.25rem] leading-[1.3] font-medium text-(--text-primary)">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-[1.7] text-(--text-muted)">
                  {step.description}
                </p>
              </li>
            ))}
          </ol>
        </EditorialSection>
      </div>
    </div>
  );
}
