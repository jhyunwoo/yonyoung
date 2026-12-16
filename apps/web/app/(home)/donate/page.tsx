import type { Metadata } from "next";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import {
  getPublicAttachments,
  getPublicSiteSettings,
} from "@/features/public/services/public-read-service";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";
import EditorialSection from "@/app/(home)/_components/editorial-section";
import { AttachmentList } from "@/app/(home)/_components/attachment-list";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.donate);

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

const DONATION_USES = [
  { title: "전시회 개최", description: "갤러리 대관 및 전시 준비 비용" },
  { title: "장비 유지보수", description: "카메라, 렌즈 등 촬영 장비 구매" },
  { title: "동아리 행사 운영비", description: "사진 기술 교육 및 워크샵 비용" },
];

export default async function DonatePage() {
  // 설정과 첨부 자료는 서로 독립적이므로 병렬로 조회한다
  const [siteSettings, attachments] = await Promise.all([
    getPublicSiteSettings(),
    getPublicAttachments("site_donate"),
  ]);

  return (
    <div className="min-h-screen bg-(--bg-primary)">
      <JsonLd
        data={buildSectionPageJsonLd(resolveSiteUrl(), "WebPage", PAGE_SEO.donate, [
          { name: "후원 안내", path: "/donate" },
        ])}
      />
      <div className="public-container pb-16 md:pb-24">
        <PageTitleHero
          eyebrow="Support"
          title="후원 안내"
          description={
            <>
              연영회의 활동을 후원해 주시면
              <br />더 좋은 사진과 전시로 보답하겠습니다.
            </>
          }
        />

        {/*
          계좌 정보는 이 페이지의 본론이라 가장 먼저, 가장 크게 둔다.
          값마다 따로 선택되도록(select-all) 라벨과 값을 나눴다 — 예전에는
          "계좌번호: …" 가 한 줄이라 복사하면 라벨까지 딸려 왔다.
        */}
        <EditorialSection eyebrow="Bank Transfer" title="계좌 이체">
          <dl className="border-t border-(--text-primary)">
            <div className="grid gap-1 border-b border-(--surface-border) py-5 sm:grid-cols-[8rem_1fr] sm:items-baseline sm:gap-6">
              <dt className="text-sm text-(--text-muted)">은행</dt>
              <dd className="text-lg text-(--text-primary) select-all">
                {siteSettings.donateBankName}
              </dd>
            </div>
            <div className="grid gap-1 border-b border-(--surface-border) py-5 sm:grid-cols-[8rem_1fr] sm:items-baseline sm:gap-6">
              <dt className="text-sm text-(--text-muted)">계좌번호</dt>
              <dd className="text-[1.75rem] leading-[1.2] font-medium tracking-[0.01em] text-(--text-primary) tabular-nums select-all md:text-[2.25rem]">
                {siteSettings.donateAccountNumber}
              </dd>
            </div>
            <div className="grid gap-1 border-b border-(--surface-border) py-5 sm:grid-cols-[8rem_1fr] sm:items-baseline sm:gap-6">
              <dt className="text-sm text-(--text-muted)">예금주</dt>
              <dd className="text-lg text-(--text-primary) select-all">
                {siteSettings.donateAccountHolder}
              </dd>
            </div>
          </dl>
        </EditorialSection>

        <EditorialSection eyebrow="Where It Goes" title="후원금 사용 내역">
          <ul className="border-t border-(--text-primary)">
            {DONATION_USES.map((use) => (
              <li
                key={use.title}
                className="grid gap-1 border-b border-(--surface-border) py-5 sm:grid-cols-[12rem_1fr] sm:items-baseline sm:gap-6"
              >
                <span className="text-base font-medium text-(--text-primary)">
                  {use.title}
                </span>
                <span className="text-base text-(--text-muted)">{use.description}</span>
              </li>
            ))}
          </ul>
        </EditorialSection>

        {attachments.length > 0 ? (
          <EditorialSection eyebrow="Reports" title="회계 자료 · 소식지">
            <p className="mb-6 text-base leading-[1.8] text-(--text-muted)">
              후원금 사용 내역과 월간연영회 소식지를 확인하실 수 있습니다.
            </p>
            <AttachmentList
              attachments={attachments}
              data-testid="donate-attachment-list"
            />
          </EditorialSection>
        ) : null}

        {/* 맺음말 — 상자 없이 본문 칸에 맞춘 짧은 글 */}
        <div className="pt-6 lg:grid lg:grid-cols-12 lg:gap-10 md:pt-10">
          <div className="space-y-2 text-base leading-[1.8] text-(--text-secondary) lg:col-span-8 lg:col-start-5">
            <p>
              후원해 주신 분들의 성함은 전시회에서 감사의 말씀과 함께 소개합니다. 작은
              관심과 응원이 저희에게 큰 힘이 됩니다.
            </p>
            {attachments.length === 0 ? (
              <p className="text-(--text-muted)">
                후원금 사용 내역은 현 운영진에게 연락주시면 열람하실 수 있습니다.
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
