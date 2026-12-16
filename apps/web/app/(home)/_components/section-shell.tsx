import { type ReactNode } from "react";
import Reveal from "@/app/(home)/_components/reveal";
import { eyebrowClass } from "@/app/(home)/_components/public-ui";

type SectionShellProps = {
  id?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
};

/**
 * 공개 페이지의 섹션 — 가운데 정렬된 대문자 eyebrow + 500 굵기 제목 + 짧은 설명.
 * 매그넘 갤러리의 섹션 머리(가운데 대문자 제목과 짧은 글)를 따른다. 섹션끼리는
 * 선이 아니라 여백으로 나눈다.
 */
export default function SectionShell({
  id,
  eyebrow,
  title,
  description,
  children,
  className,
}: SectionShellProps) {
  return (
    <section id={id} className={["py-16 md:py-24", className].join(" ")}>
      <div className="public-container">
        <Reveal className="mx-auto mb-12 max-w-3xl text-center md:mb-16">
          {eyebrow ? <p className={`mb-4 ${eyebrowClass}`}>{eyebrow}</p> : null}
          <h2 className="text-[2rem] leading-[1.15] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[2.75rem]">
            {title}
          </h2>
          {description ? (
            <p className="mx-auto mt-5 max-w-2xl text-base leading-[1.75] text-(--text-muted)">
              {description}
            </p>
          ) : null}
        </Reveal>
        {children}
      </div>
    </section>
  );
}
