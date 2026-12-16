import type { ReactNode } from "react";
import { eyebrowClass } from "@/app/(home)/_components/public-ui";

type PageTitleHeroProps = Readonly<{
  /** 제목 위 대문자 라틴 라벨 (Archive, About …) */
  eyebrow?: string;
  title: string;
  description?: ReactNode;
}>;

/**
 * 하위 페이지의 머리. 가운데 정렬, 500 굵기 제목, 아래 구분선 없이 여백으로 끝난다.
 * 페이지 폭 컨테이너(public-container) 안에 둔다.
 */
export default function PageTitleHero({
  eyebrow,
  title,
  description,
}: PageTitleHeroProps) {
  return (
    <section className="pt-12 pb-14 text-center md:pt-20 md:pb-20">
      {eyebrow ? <p className={`mb-4 ${eyebrowClass}`}>{eyebrow}</p> : null}
      <h1 className="text-[2.25rem] leading-[1.15] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[3.25rem]">
        {title}
      </h1>
      {description ? (
        <p className="mx-auto mt-5 max-w-2xl text-base leading-[1.75] text-(--text-muted) md:text-lg">
          {description}
        </p>
      ) : null}
    </section>
  );
}
