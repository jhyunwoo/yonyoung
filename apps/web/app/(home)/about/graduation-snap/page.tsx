import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type {
  ApiGraduationSnap,
  ApiGraduationSnapImage,
} from "@yonyoung/contracts/graduation-snap";
import { getPublicGraduationSnap } from "@/features/public/services/public-read-service";
import { formatGraduationSnapPeriod } from "@/features/public/model/graduation-snap";
import { shouldUseUnoptimizedImage } from "@/features/media/images/image-utils";
import { RichTextContent } from "@/features/media/rich-text/rich-text-content";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import EditorialSection from "@/app/(home)/_components/editorial-section";
import { eyebrowClass, textLinkClass } from "@/app/(home)/_components/public-ui";
import ApplyButton from "@/app/(home)/about/graduation-snap/_components/apply-button";
import { SECONDARY_BUTTON_CLASS } from "@/app/(home)/about/graduation-snap/_components/button-classes";
import ClosingPanel from "@/app/(home)/about/graduation-snap/_components/closing-panel";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.graduationSnap);

const PORTFOLIO_PATH = "/about/graduation-snap/portfolio";

/** 저장된 원본 크기로 비율을 정한다. 크기를 모르면 시안의 비율을 쓴다. */
const readAspectRatio = (image: ApiGraduationSnapImage | null, fallback: string) =>
  image?.width && image.height ? `${image.width} / ${image.height}` : fallback;

/*
  포스터 칸 폭은 사진·글 행의 포스터와 같다(ROW_PORTRAIT_SIZES 와 같은 계산): md 38%, lg 34%,
  ≥1440px 에서 1312 × 0.34 ≈ 446px. 모바일은 시안대로 16rem(256px)으로 줄여 제목과 버튼이
  첫 화면에 들어오게 한다.
  대표 사진은 최대 30rem(480px), 그보다 좁은 화면에서는 컨테이너 폭(100vw - 40px)이다.
*/
const POSTER_SIZES =
  "(min-width: 1440px) 446px, (min-width: 1024px) 34vw, (min-width: 768px) 38vw, 256px";
const FEATURE_SIZES = "(min-width: 520px) 480px, calc(100vw - 40px)";

// 안내 본문은 관리자가 쓴 리치 텍스트다. 본문은 리치 텍스트 잉크(secondary), 강조와 링크는 진한 잉크로 맞춘다.
// 대시보드 에디터(Tiptap)는 목록 항목을 <li><p>…</p></li> 로 저장한다. 항목 안 문단 여백은 지워
// 촘촘한 목록을 유지한다.
// 공용 에디터는 H2 · H3 를 끌 수 없어 본문에 제목이 들어올 수 있다. 카드 제목(h3) 아래에서 더 큰
// 제목으로 보이지 않도록 본문 문단과 같은 크기 · 굵기 · 색 · 여백으로 그린다.
const NOTICE_RICH_TEXT_CLASS =
  "!text-(--text-secondary) [&_li]:my-1.5 [&_li_p]:my-0 [&_strong]:font-medium [&_strong]:text-(--text-primary) [&_a]:!text-(--text-primary) [&_a]:font-medium [&_a]:underline-offset-4 [&_:is(h2,h3)]:!my-2 [&_:is(h2,h3)]:!text-sm [&_:is(h2,h3)]:!leading-relaxed [&_:is(h2,h3)]:!font-normal [&_:is(h2,h3)]:!text-(--text-secondary)";

/** 가는 선 목록(DESIGN.md hairline-list) — 머리선은 잉크, 행 사이는 흐린 선 */
const HAIRLINE_LIST_CLASS = "border-t border-(--text-primary)";
const HAIRLINE_ROW_CLASS = "border-b border-(--surface-border)";

function GraduationSnapHero({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <section className="grid items-center gap-10 pt-12 pb-14 md:grid-cols-[38%_1fr] md:gap-12 md:pt-20 md:pb-20 lg:grid-cols-[34%_1fr] xl:gap-16">
      <figure
        className="relative mx-auto w-full max-w-64 overflow-hidden bg-(--surface-muted) md:mx-0 md:max-w-none"
        style={{ aspectRatio: readAspectRatio(snap.posterImage, "4 / 5") }}
        data-testid="graduation-snap-poster"
        // 로딩 스켈레톤은 사진이 있을 때만 깐다. 자리 표시 문구를 덮으면 안 된다.
        {...(snap.posterImage ? { "data-image-skeleton": "" } : {})}
        suppressHydrationWarning
      >
        {snap.posterImage ? (
          <Image
            src={snap.posterImage.imageUrl}
            alt={`${snap.title} 포스터`}
            fill
            // 이 페이지의 LCP 사진이다.
            priority
            fetchPriority="high"
            unoptimized={shouldUseUnoptimizedImage(snap.posterImage.imageUrl)}
            sizes={POSTER_SIZES}
            className="object-cover"
          />
        ) : (
          <span className="flex h-full items-center justify-center p-6 text-center text-sm text-(--text-muted)">
            포스터 준비 중
          </span>
        )}
      </figure>

      <div className="flex min-w-0 flex-col md:max-w-[36rem]">
        <p className={eyebrowClass}>Yonyoung Graduation Snap</p>
        <h1 className="mt-4 text-[2.25rem] leading-[1.15] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[3.25rem]">
          {snap.title}
        </h1>
        <p className="mt-5 text-base leading-[1.75] whitespace-pre-line text-(--text-secondary) md:text-lg">
          {snap.intro}
        </p>
        {/* 모바일에서는 신청 버튼을 일정 위로 올려 첫 화면에 들어오게 한다(order). */}
        <dl className={`order-2 mt-8 md:order-none ${HAIRLINE_LIST_CLASS}`}>
          {[
            {
              label: "신청 기간",
              value: formatGraduationSnapPeriod(snap.applyStartDate, snap.applyEndDate),
            },
            {
              label: "촬영 기간",
              value: formatGraduationSnapPeriod(snap.shootStartDate, snap.shootEndDate),
            },
          ].map((fact) => (
            <div
              key={fact.label}
              className={`flex items-baseline justify-between gap-4 py-4 ${HAIRLINE_ROW_CLASS}`}
            >
              <dt className="text-sm text-(--text-muted)">{fact.label}</dt>
              <dd className="text-base font-medium tabular-nums text-(--text-primary)">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="order-1 mt-8 flex flex-wrap gap-3 md:order-none">
          <ApplyButton
            applyUrl={snap.applyUrl}
            label={snap.applyButtonLabel}
            applyEndDate={snap.applyEndDate}
            data-testid="graduation-snap-cta-apply-top"
          />
          <a
            href={snap.contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={SECONDARY_BUTTON_CLASS}
            data-testid="graduation-snap-cta-contact"
          >
            문의하기
          </a>
        </div>
      </div>
    </section>
  );
}

function GraduationSnapPackages({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <EditorialSection eyebrow="Package" title="졸업스냅 패키지 안내">
      <div
        className="grid gap-x-10 gap-y-12 sm:grid-cols-2"
        data-testid="graduation-snap-packages"
      >
        {snap.packages.map((item, index) => (
          <article key={`${item.name}-${index}`}>
            <h3 className="flex flex-wrap items-center gap-3 text-[1.25rem] leading-[1.3] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[1.375rem]">
              {item.name}
              {item.badge ? (
                <span className="rounded-full border border-(--text-primary) px-2.5 py-0.5 text-xs font-medium tracking-normal">
                  {item.badge}
                </span>
              ) : null}
            </h3>
            <p className="mt-3 text-[1.75rem] leading-[1.2] font-medium tracking-[-0.01em] tabular-nums text-(--text-primary) md:text-[2.25rem]">
              {item.price}
            </p>
            {item.details.length > 0 ? (
              <dl className={`mt-6 ${HAIRLINE_LIST_CLASS}`}>
                {item.details.map((detail, detailIndex) => (
                  <div
                    key={`${detail.label}-${detailIndex}`}
                    className={`flex justify-between gap-4 py-3 text-sm ${HAIRLINE_ROW_CLASS}`}
                  >
                    <dt className="whitespace-nowrap text-(--text-muted)">
                      {detail.label}
                    </dt>
                    <dd className="text-right text-(--text-primary)">{detail.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </article>
        ))}
      </div>
    </EditorialSection>
  );
}

function GraduationSnapDelivery({ snap }: { snap: ApiGraduationSnap }) {
  const hasNote = snap.deliveryNoteTitle.length > 0 || snap.deliveryNoteBody.length > 0;

  return (
    <EditorialSection eyebrow="Delivery" title="사진 제공 안내">
      {snap.deliverySteps.length > 0 ? (
        <ol className="grid gap-10 sm:grid-cols-2" data-testid="graduation-snap-steps">
          {snap.deliverySteps.map((step, index) => (
            <li key={`${step.title}-${index}`}>
              <p className={eyebrowClass}>Step {String(index + 1).padStart(2, "0")}</p>
              <h3 className="mt-3 text-[1.25rem] leading-[1.3] font-medium text-(--text-primary)">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-[1.7] text-(--text-muted)">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {hasNote ? (
        <div className={snap.deliverySteps.length > 0 ? "mt-12" : ""}>
          {snap.deliveryNoteTitle ? (
            <h3 className="text-base font-medium text-(--text-primary)">
              {snap.deliveryNoteTitle}
            </h3>
          ) : null}
          {snap.deliveryNoteBody ? (
            <p className="mt-2 max-w-3xl text-sm leading-[1.7] text-(--text-muted)">
              {snap.deliveryNoteBody}
            </p>
          ) : null}
        </div>
      ) : null}
    </EditorialSection>
  );
}

function GraduationSnapNotices({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <EditorialSection eyebrow="Notice" title={snap.noticeTitle}>
      <div className={HAIRLINE_LIST_CLASS} data-testid="graduation-snap-notices">
        {snap.notices.map((notice, index) => (
          <article
            key={`${notice.title}-${index}`}
            className={`grid gap-3 py-6 md:grid-cols-[12rem_1fr] md:gap-8 ${HAIRLINE_ROW_CLASS}`}
          >
            <h3 className="text-base font-medium text-(--text-primary)">
              {notice.title}
            </h3>
            <RichTextContent html={notice.bodyHtml} className={NOTICE_RICH_TEXT_CLASS} />
          </article>
        ))}
      </div>
    </EditorialSection>
  );
}

/**
 * 포트폴리오로 가는 대표 사진. 사진 전체가 링크다.
 *
 * 기본은 아래쪽 그라데이션 위의 글자, hover·키보드 포커스에서는 사진 전체를 덮는 막과 함께 글자가
 * 가운데로 커지며 올라온다(0.3초). Tailwind 의 hover 변형은 `(hover: hover)` 안에서만 걸리므로
 * 터치 기기는 기본 상태 그대로 보이고 누르면 바로 이동한다. 감소 모드에서는 전환 없이 바뀐다.
 * 글자는 hover 전에도 보이므로 "hover 에서만 보이는 정보"가 아니다. 사진 위 글자는 홈 전면 사진처럼
 * 아래쪽 검은 그라데이션 위에만 얹는다(DESIGN.md 사진 위 글자 — 인수인계 시안의 예외).
 */
function GraduationSnapFeature({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <section className="flex flex-col items-center gap-6 pt-16 md:pt-24">
      <Link
        href={PORTFOLIO_PATH}
        className="group relative block w-full max-w-[30rem] overflow-hidden bg-(--surface-muted) text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)"
        style={{ aspectRatio: readAspectRatio(snap.featureImage, "3 / 4") }}
        data-testid="graduation-snap-portfolio-link"
        {...(snap.featureImage ? { "data-image-skeleton": "" } : {})}
        suppressHydrationWarning
      >
        {snap.featureImage ? (
          <Image
            src={snap.featureImage.imageUrl}
            alt="졸업스냅 포트폴리오 대표 사진"
            fill
            unoptimized={shouldUseUnoptimizedImage(snap.featureImage.imageUrl)}
            sizes={FEATURE_SIZES}
            className="object-cover"
          />
        ) : null}
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-linear-to-t from-black/60 via-black/25 via-35% to-transparent to-60%"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-black/50 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
        />
        <span className="absolute inset-x-0 bottom-6 text-center text-lg font-medium tracking-[0.04em] transition-[bottom,translate,font-size] duration-300 group-hover:bottom-1/2 group-hover:translate-y-1/2 group-hover:text-2xl group-focus-visible:bottom-1/2 group-focus-visible:translate-y-1/2 group-focus-visible:text-2xl motion-reduce:transition-none md:bottom-8 md:text-xl md:group-hover:text-[1.75rem] md:group-focus-visible:text-[1.75rem]">
          포트폴리오 보러가기 <span aria-hidden="true">→</span>
        </span>
      </Link>
      {snap.credit ? (
        <p className="text-center text-sm text-(--text-muted)">— by {snap.credit} —</p>
      ) : null}
    </section>
  );
}

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 * 신청 마감 여부는 "지금"이 필요하지만 서버가 아니라 신청 버튼 아일랜드가 정한다(apply-button.tsx).
 */
export const instant = true;

export default async function GraduationSnapPage() {
  const snap = await getPublicGraduationSnap();
  const hasDelivery =
    snap.deliverySteps.length > 0 ||
    snap.deliveryNoteTitle.length > 0 ||
    snap.deliveryNoteBody.length > 0;

  return (
    <div
      className="min-h-screen bg-(--bg-primary)"
      data-testid="about-graduation-snap-page"
    >
      <JsonLd
        data={buildSectionPageJsonLd(
          resolveSiteUrl(),
          "WebPage",
          PAGE_SEO.graduationSnap,
          [
            { name: "소개", path: "/about" },
            { name: "졸업스냅 프로젝트", path: "/about/graduation-snap" },
          ],
        )}
      />
      <div className="public-container pb-16 md:pb-24">
        <GraduationSnapHero snap={snap} />
        {snap.packages.length > 0 ? <GraduationSnapPackages snap={snap} /> : null}
        {hasDelivery ? <GraduationSnapDelivery snap={snap} /> : null}
        {snap.notices.length > 0 ? <GraduationSnapNotices snap={snap} /> : null}
        <GraduationSnapFeature snap={snap} />
        <ClosingPanel
          title={snap.closingTitle}
          text={snap.closingText}
          data-testid="graduation-snap-closing"
          actions={
            <ApplyButton
              applyUrl={snap.applyUrl}
              label={snap.applyButtonLabel}
              applyEndDate={snap.applyEndDate}
              data-testid="graduation-snap-cta-apply-bottom"
            />
          }
          footer={
            <a
              href={snap.contactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`mt-4 ${textLinkClass}`}
            >
              문의사항은 여기로 부탁드립니다
            </a>
          }
        />
      </div>
    </div>
  );
}
