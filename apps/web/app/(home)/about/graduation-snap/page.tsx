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
import SectionShell from "@/app/(home)/_components/section-shell";
import ApplyButton from "@/app/(home)/about/graduation-snap/_components/apply-button";
import { SECONDARY_BUTTON_CLASS } from "@/app/(home)/about/graduation-snap/_components/button-classes";
import ClosingPanel from "@/app/(home)/about/graduation-snap/_components/closing-panel";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.graduationSnap);

const PORTFOLIO_PATH = "/about/graduation-snap/portfolio";

/** 저장된 원본 크기로 비율을 정한다. 크기를 모르면 시안의 비율을 쓴다. */
const readAspectRatio = (image: ApiGraduationSnapImage | null, fallback: string) =>
  image?.width && image.height ? `${image.width} / ${image.height}` : fallback;

/*
  포스터 칸 폭: 모바일 16rem(256px), md 2열의 반(약 45vw), lg 26rem(416px).
  대표 사진은 최대 30rem(480px)이고 그보다 좁은 화면에서는 거터(32px)를 뺀 폭이다.
*/
const POSTER_SIZES = "(min-width: 1024px) 416px, (min-width: 768px) 45vw, 256px";
const FEATURE_SIZES = "(min-width: 512px) 480px, calc(100vw - 32px)";

// 안내 카드 본문은 관리자가 쓴 리치 텍스트다. 시안의 목록처럼 본문은 흐린 잉크, 강조와 링크는 진한 잉크로 맞춘다.
// 대시보드 에디터(Tiptap)는 목록 항목을 <li><p>…</p></li> 로 저장한다. 항목 안 문단 여백은 지워
// 시안처럼 촘촘한 목록을 유지한다.
const NOTICE_RICH_TEXT_CLASS =
  "!text-(--text-muted) [&_li]:my-1.5 [&_li_p]:my-0 [&_strong]:text-(--text-primary) [&_a]:!text-(--text-primary) [&_a]:font-semibold [&_a]:underline-offset-4";

const CARD_CLASS = "border border-(--surface-border) p-6";

function GraduationSnapHero({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <section className="px-4 pt-8 pb-12 md:px-8 md:pt-12 md:pb-16">
      <div className="mx-auto grid w-full max-w-[1200px] items-center gap-8 md:grid-cols-2 md:gap-10 lg:grid-cols-[26rem_1fr] lg:gap-16">
        <figure
          className="relative mx-auto w-full max-w-64 overflow-hidden border border-(--surface-border) bg-(--surface-muted) md:mx-0 md:max-w-[26rem]"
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
              priority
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

        <div className="flex flex-col">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-(--text-muted)">
            Yonyoung Graduation Snap
          </p>
          <h1 className="mt-3 text-[2rem] leading-[1.2] tracking-[-0.02em] break-keep text-(--text-primary) md:text-[3rem]">
            {snap.title}
          </h1>
          <p className="mt-4 text-base leading-[1.8] whitespace-pre-line break-keep text-(--text-muted) md:text-lg">
            {snap.intro}
          </p>
          {/* 모바일에서는 신청 버튼을 일정 위로 올려 첫 화면에 들어오게 한다(order). */}
          <dl className="order-2 mt-6 border-t border-(--surface-border) md:order-none">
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
                className="flex justify-between gap-4 border-b border-(--surface-border) py-4"
              >
                <dt className="text-sm font-semibold text-(--text-muted)">
                  {fact.label}
                </dt>
                <dd className="text-base font-semibold text-(--text-primary)">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="order-1 mt-7 flex flex-wrap gap-3 md:order-none">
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
      </div>
    </section>
  );
}

function GraduationSnapPackages({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <SectionShell eyebrow="Package" title="졸업스냅 패키지 안내">
      <div className="grid gap-4 md:grid-cols-2" data-testid="graduation-snap-packages">
        {snap.packages.map((item, index) => (
          <article key={`${item.name}-${index}`} className={CARD_CLASS}>
            <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-(--text-primary)">
              {item.name}
              {item.badge ? (
                <span className="border border-(--surface-border) px-2 py-0.5 text-xs font-medium text-(--text-muted)">
                  {item.badge}
                </span>
              ) : null}
            </h3>
            <p className="mt-2 text-[2rem] leading-tight tracking-[-0.02em] text-(--text-primary)">
              {item.price}
            </p>
            {item.details.length > 0 ? (
              <dl className="mt-4">
                {item.details.map((detail, detailIndex) => (
                  <div
                    key={`${detail.label}-${detailIndex}`}
                    className="flex justify-between gap-4 border-t border-(--surface-border) py-3 text-sm"
                  >
                    <dt className="font-semibold whitespace-nowrap text-(--text-primary)">
                      {detail.label}
                    </dt>
                    <dd className="text-right break-keep text-(--text-muted)">
                      {detail.value}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </article>
        ))}
      </div>
    </SectionShell>
  );
}

function GraduationSnapDelivery({ snap }: { snap: ApiGraduationSnap }) {
  const hasNote = snap.deliveryNoteTitle.length > 0 || snap.deliveryNoteBody.length > 0;

  return (
    <SectionShell eyebrow="Delivery" title="사진 제공 안내">
      {snap.deliverySteps.length > 0 ? (
        <ol className="grid gap-4 md:grid-cols-4" data-testid="graduation-snap-steps">
          {snap.deliverySteps.map((step, index) => (
            <li
              key={`${step.title}-${index}`}
              className="border border-(--surface-border) p-5"
            >
              <span
                className="inline-flex h-7 w-7 items-center justify-center border border-(--surface-border) text-sm font-semibold text-(--text-primary)"
                aria-hidden="true"
              >
                {index + 1}
              </span>
              <h3 className="mt-4 text-base font-semibold text-(--text-primary)">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-[1.7] break-keep text-(--text-muted)">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
      {hasNote ? (
        <div
          className={`border-l-4 border-(--text-primary) bg-(--bg-secondary) px-5 py-4 ${snap.deliverySteps.length > 0 ? "mt-6" : ""}`}
        >
          {snap.deliveryNoteTitle ? (
            <p className="text-sm font-semibold text-(--text-primary)">
              {snap.deliveryNoteTitle}
            </p>
          ) : null}
          {snap.deliveryNoteBody ? (
            <p className="mt-1 text-sm leading-[1.7] break-keep text-(--text-muted)">
              {snap.deliveryNoteBody}
            </p>
          ) : null}
        </div>
      ) : null}
    </SectionShell>
  );
}

function GraduationSnapNotices({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <SectionShell eyebrow="Notice" title={snap.noticeTitle}>
      <div className="grid gap-4 md:grid-cols-2" data-testid="graduation-snap-notices">
        {snap.notices.map((notice, index) => (
          <article key={`${notice.title}-${index}`} className={CARD_CLASS}>
            <h3 className="text-lg font-semibold text-(--text-primary)">
              {notice.title}
            </h3>
            <RichTextContent
              html={notice.bodyHtml}
              className={`mt-3 ${NOTICE_RICH_TEXT_CLASS}`}
            />
          </article>
        ))}
      </div>
    </SectionShell>
  );
}

/**
 * 포트폴리오로 가는 대표 사진. 사진 전체가 링크다.
 *
 * 기본은 아래쪽 그라데이션 위의 글자, hover·키보드 포커스에서는 사진 전체를 덮는 막과 함께 글자가
 * 가운데로 커지며 올라온다(0.3초). Tailwind 의 hover 변형은 `(hover: hover)` 안에서만 걸리므로
 * 터치 기기는 기본 상태 그대로 보이고 누르면 바로 이동한다. 감소 모드에서는 전환 없이 바뀐다.
 * 덮개 색은 사진 위에만 쓰이므로 테마와 무관하게 고정이다(인수인계 문서의 예외).
 */
function GraduationSnapFeature({ snap }: { snap: ApiGraduationSnap }) {
  return (
    <section className="px-4 py-12 md:px-8 md:py-16">
      <div className="mx-auto flex w-full max-w-[1200px] flex-col items-center gap-6">
        <Link
          href={PORTFOLIO_PATH}
          className="group relative block w-full max-w-[30rem] overflow-hidden border border-(--surface-border) bg-(--surface-muted) text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)"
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
            className="absolute inset-0 bg-linear-to-t from-[rgba(20,24,45,0.75)] via-[rgba(20,24,45,0.25)] via-35% to-[rgba(20,24,45,0)] to-60%"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-[rgba(20,24,45,0.55)] opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
          />
          <span className="absolute inset-x-0 bottom-6 text-center text-lg font-semibold tracking-[0.04em] transition-[bottom,translate,font-size] duration-300 group-hover:bottom-1/2 group-hover:translate-y-1/2 group-hover:text-2xl group-focus-visible:bottom-1/2 group-focus-visible:translate-y-1/2 group-focus-visible:text-2xl motion-reduce:transition-none md:bottom-8 md:text-xl md:group-hover:text-[1.75rem] md:group-focus-visible:text-[1.75rem]">
            포트폴리오 보러가기 <span aria-hidden="true">→</span>
          </span>
        </Link>
        {snap.credit ? (
          <p className="text-center text-sm text-(--text-muted)">— by {snap.credit} —</p>
        ) : null}
      </div>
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
      <GraduationSnapHero snap={snap} />
      {snap.packages.length > 0 ? <GraduationSnapPackages snap={snap} /> : null}
      {hasDelivery ? <GraduationSnapDelivery snap={snap} /> : null}
      {snap.notices.length > 0 ? <GraduationSnapNotices snap={snap} /> : null}
      <GraduationSnapFeature snap={snap} />
      <div className="px-4 pb-16 md:px-8 md:pb-20">
        <div className="mx-auto w-full max-w-[1200px]">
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
                className="mt-4 inline-flex min-h-11 items-center text-sm text-(--text-muted) underline underline-offset-4"
              >
                문의사항은 여기로 부탁드립니다
              </a>
            }
          />
        </div>
      </div>
    </div>
  );
}
