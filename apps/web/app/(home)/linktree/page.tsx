import type { Metadata } from "next";
import { listPublicLinktrees } from "@/features/public/services/public-read-service";
import { createPageMetadata, resolveSiteUrl } from "@/features/seo/metadata/seo";
import { PAGE_SEO } from "@/features/seo/metadata/page-seo";
import JsonLd from "@/features/seo/structured-data/json-ld";
import { buildSectionPageJsonLd } from "@/features/seo/structured-data/schema-builders";
import PageTitleHero from "@/app/(home)/_components/page-title-hero";

export const metadata: Metadata = createPageMetadata(PAGE_SEO.linktree);

/**
 * Instant Navigation 계약 (Next.js 16.3).
 *
 * 이 라우트로 이동할 때 요청 시점 작업을 기다리지 않고 곧바로 의미 있는 UI 가
 * 나와야 한다는 선언이다. 빌드가 이를 검증하므로, 나중에 누군가 이 트리 위쪽에서
 * `cookies()` · `headers()` · `await params` · 캐시되지 않은 fetch 를 하면 빌드가
 * 깨진다 — 성능 회귀가 리뷰가 아니라 CI 에서 잡힌다.
 */
export const instant = true;

// 그룹 이름은 관리자가 입력한 값이라 eyebrow 의 대문자 · 넓은 자간을 쓰지 않는다
// (DESIGN.md 대문자 사용 규칙). 작은 muted 라벨이라는 위계만 유지한다.
const groupHeadingClass = "mb-4 text-sm font-medium text-(--text-muted) wrap-anywhere";

export default async function LinktreePage() {
  const linktrees = await listPublicLinktrees();

  return (
    <div className="min-h-screen bg-(--bg-primary)">
      <JsonLd
        data={buildSectionPageJsonLd(resolveSiteUrl(), "WebPage", PAGE_SEO.linktree, [
          { name: "공식 링크", path: "/linktree" },
        ])}
      />
      <div className="public-container pb-16 md:pb-24">
        <PageTitleHero
          eyebrow="Links"
          title="공식 링크"
          description="연영회 공식 채널 및 서비스"
        />

        {/* 그룹마다 한 단. 링크는 상자 대신 가는 선으로 나눈 목록이다. */}
        <section
          className="grid grid-cols-1 gap-x-10 gap-y-14 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="linktree-groups"
        >
          {linktrees.length === 0 ? (
            <div>
              <h2 className={groupHeadingClass}>링크</h2>
              <p className="py-5 text-sm text-(--text-muted)">준비 중입니다.</p>
            </div>
          ) : (
            linktrees.map((group) => (
              <article key={group.id} data-testid={`linktree-group-card-${group.id}`}>
                <h2 className={groupHeadingClass}>{group.name}</h2>
                {group.items.length > 0 ? (
                  <ul className="border-t border-(--surface-border)">
                    {group.items.map((item) => (
                      <li key={item.id} className="border-b border-(--surface-border)">
                        <a
                          href={item.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="group flex min-h-14 w-full items-center justify-between gap-4 py-4 text-(--text-primary) no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--text-primary)"
                          data-testid={`linktree-item-card-${item.id}`}
                        >
                          {/* 공백 없는 긴 링크 이름이 좁은 화면에서 줄을 밀어내지
                              않도록 임의 위치에서 줄바꿈한다. */}
                          <span className="min-w-0 text-base font-medium wrap-anywhere underline-offset-4 group-hover:underline">
                            {item.name}
                          </span>
                          <span
                            aria-hidden="true"
                            className="shrink-0 text-(--text-muted) transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                          >
                            ↗
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="border-t border-(--surface-border) py-5 text-sm text-(--text-muted)">
                    준비 중입니다.
                  </p>
                )}
              </article>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
