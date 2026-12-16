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

/** 졸업스냅 두 페이지의 마지막 신청 영역. */
export default function ClosingPanel({
  title,
  text,
  actions,
  footer,
  "data-testid": testId,
}: ClosingPanelProps) {
  return (
    <section
      className="border border-(--surface-border) bg-(--bg-secondary) px-5 py-10 text-center md:px-8 md:py-14"
      data-testid={testId}
    >
      <h2 className="text-[1.3rem] leading-snug tracking-[-0.02em] break-keep text-(--text-primary)">
        {title}
      </h2>
      {text ? <p className="mt-2 text-sm text-(--text-muted)">{text}</p> : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>
      {footer}
    </section>
  );
}
