import type { ReactNode } from "react";

type ClosingPanelProps = {
  title: string;
  /** 제목 밑 한 줄. 비어 있으면 그리지 않는다. */
  text?: string;
  /** 버튼 줄 */
  actions: ReactNode;
  /** 버튼 줄 밑에 덧붙일 것(문의 링크 등) */
  footer?: ReactNode;
  "data-testid"?: string;
};

/**
 * 졸업스냅 두 페이지의 마지막 신청 영역. 상자 없이 가운데 정렬한 제목·한 줄·버튼만 둔다
 * (홈의 "아카이브 보러가기" 블록과 같은 모양). 앞 내용과는 여백으로 나눈다.
 */
export default function ClosingPanel({
  title,
  text,
  actions,
  footer,
  "data-testid": testId,
}: ClosingPanelProps) {
  return (
    <section className="pt-16 text-center md:pt-24" data-testid={testId}>
      <h2 className="text-[1.625rem] leading-[1.25] font-medium tracking-[-0.01em] text-(--text-primary) md:text-[2rem]">
        {title}
      </h2>
      {text ? (
        <p className="mt-4 text-base tabular-nums text-(--text-muted)">{text}</p>
      ) : null}
      <div className="mt-8 flex flex-wrap justify-center gap-3">{actions}</div>
      {footer}
    </section>
  );
}
