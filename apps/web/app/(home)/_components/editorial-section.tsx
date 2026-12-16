import type { ReactNode } from "react";
import { eyebrowClass, sectionHeadingClass } from "@/app/(home)/_components/public-ui";

type EditorialSectionProps = {
  /** 제목 위 대문자 라틴 라벨 */
  eyebrow?: string;
  title: string;
  /** h2 의 id — section 의 aria-labelledby 로도 쓴다 */
  headingId?: string;
  children: ReactNode;
  "data-testid"?: string;
};

/**
 * 글이 주인공인 페이지(소개 · 모집 · 후원)의 한 덩어리.
 *
 * 데스크톱에서는 왼쪽 4칸에 제목, 오른쪽 8칸에 본문을 두고 모바일에서는 위아래로
 * 쌓는다. 상자나 구분선 없이 위아래 여백으로만 섹션을 나눈다(매그넘 갤러리의 왼쪽
 * 정렬 리치 텍스트 블록).
 */
export default function EditorialSection({
  eyebrow,
  title,
  headingId,
  children,
  "data-testid": dataTestId,
}: EditorialSectionProps) {
  return (
    <section
      className="grid gap-6 py-10 md:py-14 lg:grid-cols-12 lg:gap-10"
      aria-labelledby={headingId}
      data-testid={dataTestId}
    >
      <div className="lg:col-span-4">
        {eyebrow ? <p className={`mb-3 ${eyebrowClass}`}>{eyebrow}</p> : null}
        <h2 id={headingId} className={sectionHeadingClass}>
          {title}
        </h2>
      </div>
      <div className="min-w-0 lg:col-span-8">{children}</div>
    </section>
  );
}
