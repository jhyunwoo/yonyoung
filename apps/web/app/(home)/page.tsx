import Link from "next/link";
import { Suspense } from "react";
import Reveal from "@/app/(home)/_components/reveal";
import SectionShell from "@/app/(home)/_components/section-shell";
import HeroShowcase from "@/app/(home)/_components/hero-showcase";
import {
  ImageWithTextRow,
  PhotoCaptionCard,
  ROW_LANDSCAPE_SIZES,
} from "@/app/(home)/_components/editorial-media";
import { buttonOutlineClass } from "@/app/(home)/_components/public-ui";
import PageViewTracker from "@/app/_components/page-view-tracker";
import {
  flattenLinktreeItems,
  getPublicHomeHero,
  listPublicActivities,
  listPublicLinktrees,
} from "@/features/public/services/public-read-service";
import { getHeroExhibitions } from "@/features/public/model/home-hero-feature";
import { readRemoteImageDimensions } from "@/features/media/server/remote-image-dimensions";
import { resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import {
  buildOrganizationId,
  buildWebsiteId,
} from "@/features/seo/structured-data/schema-builders";
import { formatKoreanDateRange } from "@/shared/utils/date-formatters";

const getHomeHero = async () => {
  const hero = await getPublicHomeHero();
  // 전시 포스터는 원본 크기를 저장하지 않아 서버에서 앞부분 바이트로 읽는다(`"use cache"`,
  // 전시 목록과 같은 읽기). 히어로 포스터 틀을 실제 비율로 잡는 데 쓰고, 읽지 못하면 null(2:3).
  // 고른 전시가 여럿이면 장마다 비율이 다르므로 모두 읽는다(섞어 고른 장 중에서는 전시만).
  const exhibitionPosterDimensions = await Promise.all(
    getHeroExhibitions(hero).map((exhibition) =>
      readRemoteImageDimensions(exhibition.coverImageUrl),
    ),
  );
  return { hero, exhibitionPosterDimensions };
};

const getHomePrimaryData = async () => {
  return Promise.all([
    listPublicActivities(),
    // 히어로는 사이트 설정(최근 전시 · 직접 고른 전시 · 활동 · 졸업스냅)에 따라 서버에서 정한다.
    // 캐시된 읽기만 조합하므로 instant 계약을 깨지 않는다. 예전에는 클라이언트가 하이드레이션 후
    // 전시를 다시 골라 LCP 이미지를 두 번 받았다.
    getHomeHero(),
  ]);
};

const getHomeQuickLinks = async () => {
  const linktrees = await listPublicLinktrees();
  return flattenLinktreeItems(linktrees).slice(0, 6);
};

/*
  최근 활동 중 앞의 두 개는 "사진 한쪽 · 글 한쪽" 행으로, 나머지는 2열 격자로 둔다.
  2열 한 칸은 ≥1440px 에서 (1312 - 40) / 2 = 636px, 그 아래 sm 이상은 화면의 46% 미만이다.
*/
const FEATURED_ACTIVITY_COUNT = 2;
const ACTIVITY_GRID_SIZES =
  "(min-width: 1440px) 636px, (min-width: 640px) 46vw, calc(100vw - 40px)";

const HomeQuickLinksSection = async () => {
  const quickLinks = await getHomeQuickLinks();

  return (
    <SectionShell
      id="quick-links"
      eyebrow="Quick Access"
      title="자주 찾는 링크"
      description="공식 링크와 커뮤니티 채널을 한 번에 연결합니다."
    >
      <div
        className="grid gap-x-10 gap-y-2 sm:grid-cols-2 lg:grid-cols-3"
        data-testid="home-quicklinks-grid"
      >
        {quickLinks.length === 0 ? (
          <p className="text-sm text-(--text-muted)">공개 링크트리 항목이 없습니다.</p>
        ) : (
          quickLinks.map((item, index) => (
            <Reveal key={item.id} delay={index * 0.04} className="min-w-0 h-full">
              <a
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`home-quicklink-card-${item.id}`}
                className="group flex h-full min-w-0 flex-col border-t border-(--surface-border) py-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)"
              >
                {/* 그룹 이름은 관리자가 입력한 값이라 eyebrow 의 대문자 · 넓은 자간을 쓰지 않는다
                    (링크트리 페이지와 같은 작은 muted 라벨). */}
                <p className="text-sm font-medium text-(--text-muted) wrap-anywhere">
                  {item.groupName}
                </p>
                {/* 공백 없는 긴 링크 이름이 좁은 화면에서 칸을 밀어내지
                    않도록 임의 위치에서 줄바꿈한다. */}
                <p className="mt-2 text-base font-medium text-(--text-primary) wrap-anywhere underline-offset-4 group-hover:underline">
                  {item.name}
                </p>
                <p className="mt-1 truncate text-sm text-(--text-muted)">{item.link}</p>
              </a>
            </Reveal>
          ))
        )}
      </div>

      <Reveal className="mt-16 text-center md:mt-20">
        <p className="text-base text-(--text-muted)">
          연영회의 더 많은 전시와 활동을 아카이브에서 확인해보세요.
        </p>
        <Link
          href="/archive/records"
          data-testid="home-cta-archive-bottom"
          className={`mt-6 ${buttonOutlineClass}`}
        >
          아카이브 보러가기
        </Link>
      </Reveal>
    </SectionShell>
  );
};

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

export default async function HomePage() {
  const [activities, { hero, exhibitionPosterDimensions }] = await getHomePrimaryData();

  const recentActivities = activities.slice(0, 6);
  const featuredActivities = recentActivities.slice(0, FEATURED_ACTIVITY_COUNT);
  const gridActivities = recentActivities.slice(FEATURED_ACTIVITY_COUNT);
  const siteUrl = resolveSiteUrl();
  const organizationId = buildOrganizationId(siteUrl);
  const websiteId = buildWebsiteId(siteUrl);
  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": organizationId,
    name: "연영회",
    alternateName: [
      "YonYoung",
      "연세대학교 중앙사진동아리 연영회",
      "Yonsei University Photography Club",
    ],
    url: siteUrl,
    logo: `${siteUrl}/android-chrome-512x512.png`,
    image: `${siteUrl}/android-chrome-512x512.png`,
    description: PAGE_SEO.home.description,
    foundingDate: "1966",
    sameAs: [
      "https://www.instagram.com/yonyoungpage",
      // 연세대학교 총동아리연합회 중앙동아리 소개 페이지
      "https://dongari.yonsei.ac.kr/kr/dongari/dongari_view.php?idx=166",
    ],
    parentOrganization: {
      "@type": "CollegeOrUniversity",
      name: "연세대학교",
      url: "https://www.yonsei.ac.kr",
      // 같은 이름의 다른 단체와 섞이지 않도록 학교 엔티티를 위키백과로 못 박는다.
      sameAs: [
        "https://ko.wikipedia.org/wiki/연세대학교",
        "https://en.wikipedia.org/wiki/Yonsei_University",
      ],
    },
  };
  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": websiteId,
    name: "연영회",
    alternateName: ["YonYoung", "연세대학교 중앙사진동아리 연영회"],
    url: siteUrl,
    inLanguage: "ko-KR",
    publisher: {
      "@id": organizationId,
    },
  };

  return (
    <div className="pb-8 md:pb-12">
      <PageViewTracker pageType="home" />
      <JsonLd data={organizationJsonLd} />
      <JsonLd data={websiteJsonLd} />
      <HeroShowcase
        hero={hero}
        exhibitionPosterDimensions={exhibitionPosterDimensions}
        recentActivities={recentActivities}
      />

      <SectionShell
        id="recent-activities"
        eyebrow="Latest Activities"
        title="최근 활동 기록"
        description="가장 최근의 연영회 활동을 사진과 함께 확인해보세요."
      >
        <div data-testid="home-activities-grid">
          {recentActivities.length === 0 ? (
            <p className="text-center text-base text-(--text-muted)">
              아직 공개된 활동이 없습니다. 관리자에서 활동을 추가하면 여기에 반영됩니다.
            </p>
          ) : (
            <>
              <div className="space-y-16 md:space-y-28">
                {featuredActivities.map((activity, index) => (
                  <Reveal key={activity.id}>
                    <ImageWithTextRow
                      href={`/archive/records/${activity.id}`}
                      testId={`home-activity-card-${activity.id}`}
                      ariaLabel={`${activity.title} 상세 보기`}
                      imageUrl={activity.coverImageUrl}
                      imageAlt={activity.title}
                      sizes={ROW_LANDSCAPE_SIZES}
                      reverse={index % 2 === 1}
                      subtitle={formatKoreanDateRange(
                        activity.startDate,
                        activity.endDate,
                      )}
                      title={activity.title}
                      ctaLabel="활동 기록 보기"
                    />
                  </Reveal>
                ))}
              </div>
              {gridActivities.length > 0 ? (
                <div className="mt-20 grid grid-cols-1 gap-x-10 gap-y-14 sm:grid-cols-2 md:mt-28 md:gap-y-16">
                  {gridActivities.map((activity, index) => (
                    <Reveal key={activity.id} delay={index * 0.04}>
                      <PhotoCaptionCard
                        href={`/archive/records/${activity.id}`}
                        testId={`home-activity-card-${activity.id}`}
                        ariaLabel={`${activity.title} 상세 보기`}
                        imageUrl={activity.coverImageUrl}
                        imageAlt={activity.title}
                        sizes={ACTIVITY_GRID_SIZES}
                        meta={formatKoreanDateRange(activity.startDate, activity.endDate)}
                        title={activity.title}
                      />
                    </Reveal>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </SectionShell>

      <Suspense
        fallback={
          <SectionShell
            id="quick-links"
            eyebrow="Quick Access"
            title="자주 찾는 링크"
            description="공식 링크와 커뮤니티 채널을 한 번에 연결합니다."
          >
            <div className="h-36 animate-pulse bg-(--surface-muted) motion-reduce:animate-none" />
          </SectionShell>
        }
      >
        <HomeQuickLinksSection />
      </Suspense>
    </div>
  );
}
