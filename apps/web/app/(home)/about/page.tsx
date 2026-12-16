import type { Metadata } from "next";
import Link from "next/link";
import { listPublicGenerations } from "@/features/public/services/public-read-service";
import { formatKoreanYearRange } from "@/shared/utils/date-formatters";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";
import EditorialSection from "@/app/(home)/_components/editorial-section";
import { eyebrowClass, textLinkClass } from "@/app/(home)/_components/public-ui";

const activityHighlights = [
  {
    title: "세미나와 정기 출사",
    description:
      "사진 이론과 촬영법, 후보정 과정을 함께 배우고 서울 곳곳에서 정기 출사를 진행합니다.",
    href: "/archive/records",
    linkLabel: "실제 활동 기록 보기",
  },
  {
    title: "사진전과 보도 기록",
    description:
      "정기전과 신인전, 교내 행사의 보도사진전을 기획하고 작품을 직접 선보입니다.",
    href: "/archive/exhibitions",
    linkLabel: "지난 전시회 보기",
  },
  {
    title: "새로운 사진가와의 만남",
    description: "매년 새 기수를 모집해 사진을 매개로 배우고 기록할 구성원을 맞이합니다.",
    href: "/about/recruiting",
    linkLabel: "리크루팅 안내 보기",
  },
];

const annualActivities = [
  { month: "March", title: "리크루팅" },
  { month: "May", title: "연세대학교 대동제 보도 사진전" },
  { month: "June", title: "MT" },
  { month: "August", title: "정기 사진전" },
  { month: "October", title: "정기연고전 보도 사진전" },
  { month: "February", title: "신인 사진전" },
];

export const metadata: Metadata = createPageMetadata(PAGE_SEO.about);

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

export default async function AboutPage() {
  const generations = await listPublicGenerations();
  const splitIndex = Math.ceil(annualActivities.length / 2);
  const activityColumns = [
    annualActivities.slice(0, splitIndex),
    annualActivities.slice(splitIndex),
  ];

  return (
    <div className="min-h-screen bg-(--bg-primary)">
      <JsonLd
        data={buildSectionPageJsonLd(resolveSiteUrl(), "AboutPage", PAGE_SEO.about, [
          { name: "소개", path: "/about" },
        ])}
      />
      <div className="public-container pb-16 md:pb-24" data-testid="about-page">
        <PageTitleHero
          eyebrow="About"
          title="연영회 소개"
          description="연영회는 1966년 창립한 연세대학교 중앙사진동아리입니다. 함께 배우고 촬영하며, 전시와 기록으로 서로의 시선을 나눕니다."
        />

        <EditorialSection
          eyebrow="What We Do"
          title="대학교 사진 동아리에서는 어떤 활동을 하나요?"
          headingId="about-identity"
        >
          <div className="max-w-3xl space-y-5 text-base leading-[1.8] text-(--text-secondary) md:text-lg">
            <p>
              연영회는 사진 이론과 촬영, 보정 경험을 나누는 세미나와 정기 출사를
              진행합니다. 구성원이 직접 기획한 프로젝트와 작품은 대동제·연고전 보도사진전,
              정기 사진전과 신인 사진전을 통해 교내외 관람객에게 소개합니다.
            </p>
            <p>
              기수와 전공에 관계없이 서로의 사진을 함께 보고 이야기하며, 동문과 다른 대학
              사진동아리와도 교류합니다. 촬영에서 전시까지 한 해의 과정을 함께 경험하는
              것이 연영회 활동의 중심입니다.
            </p>
          </div>

          <div className="mt-14 grid gap-12 md:grid-cols-3 md:gap-10">
            {activityHighlights.map((item, index) => (
              <article key={item.title}>
                <p className={eyebrowClass}>{String(index + 1).padStart(2, "0")}</p>
                <h3 className="mt-3 text-[1.25rem] leading-[1.3] font-medium text-(--text-primary)">
                  {item.title}
                </h3>
                <p className="mt-3 text-sm leading-[1.8] text-(--text-muted)">
                  {item.description}
                </p>
                <Link href={item.href} className={`mt-3 ${textLinkClass}`}>
                  {item.linkLabel}
                </Link>
              </article>
            ))}
          </div>
        </EditorialSection>

        <EditorialSection
          eyebrow="Our Year"
          title="연간 활동"
          data-testid="about-annual-activities"
        >
          <div className="grid gap-x-10 md:grid-cols-2">
            {activityColumns.map((column, index) => (
              <ul key={`about-activities-${index}`}>
                {column.map((activity) => (
                  <li
                    key={`${activity.month}-${activity.title}`}
                    className="flex items-baseline justify-between gap-6 border-b border-(--surface-border) py-4"
                  >
                    <span className={eyebrowClass}>{activity.month}</span>
                    <span className="text-right text-base text-(--text-primary)">
                      {activity.title}
                    </span>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </EditorialSection>

        <EditorialSection eyebrow="History" title="연혁" data-testid="about-history">
          <ol>
            <li className="flex items-baseline justify-between gap-6 border-b border-(--surface-border) py-4">
              <span className="text-base font-medium text-(--text-primary)">1966</span>
              <span className="text-right text-sm text-(--text-muted)">연영회 창단</span>
            </li>

            {generations.map((generation) => (
              <li
                key={generation.id}
                className="flex items-baseline justify-between gap-6 border-b border-(--surface-border) py-4"
                data-testid={`about-generation-card-${generation.id}`}
              >
                <span className="text-base font-medium text-(--text-primary)">
                  {generation.name}
                </span>
                <span className="text-right text-sm text-(--text-muted) tabular-nums">
                  {formatKoreanYearRange(generation.startDate, generation.endDate)}
                </span>
              </li>
            ))}

            {generations.length === 0 ? (
              <li className="py-4 text-sm text-(--text-muted)">
                공개된 기수 정보가 없습니다.
              </li>
            ) : null}
          </ol>
        </EditorialSection>
      </div>
    </div>
  );
}
