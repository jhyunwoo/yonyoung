"use client";

import { useId, type ReactNode } from "react";

/** 설정 폼(기본 설정·모집 계획)과 같은 입력 모양. */
export const INPUT_CLASS_NAME =
  "w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition focus-visible:border-primary focus-visible:shadow-(--shadow-focus) disabled:cursor-not-allowed disabled:opacity-60";

const SMALL_BUTTON_CLASS_NAME =
  "inline-flex min-h-9 items-center rounded-lg border border-hairline-strong bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50";

const DANGER_SMALL_BUTTON_CLASS_NAME =
  "inline-flex min-h-9 items-center rounded-lg border border-danger-hairline bg-surface px-2.5 text-xs font-semibold text-danger-text transition hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50";

export const ADD_BUTTON_CLASS_NAME =
  "inline-flex min-h-10 items-center rounded-lg border border-dashed border-hairline-strong bg-surface px-3 text-sm font-semibold text-ink-secondary transition hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50";

type TextFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** 계약에 길이 제한이 없는 칸(링크)은 생략한다. */
  maxLength?: number;
  disabled: boolean;
  /** 여러 줄 입력. 줄바꿈은 공개 페이지에 그대로 보인다. */
  multiline?: boolean;
  type?: "text" | "url";
  hint?: ReactNode;
  placeholder?: string;
};

/** 라벨 · 입력 · 도움말 한 칸. 최대 길이는 계약(GRADUATION_SNAP_LIMITS)과 같은 값을 받는다. */
export function TextField({
  label,
  value,
  onChange,
  maxLength,
  disabled,
  multiline = false,
  type = "text",
  hint,
  placeholder,
}: TextFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const shared = {
    id,
    value,
    maxLength,
    disabled,
    placeholder,
    "aria-describedby": hint ? hintId : undefined,
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink-secondary">
        {label}
      </label>
      {multiline ? (
        <textarea
          {...shared}
          onChange={(event) => onChange(event.target.value)}
          className={`${INPUT_CLASS_NAME} min-h-24 resize-y`}
        />
      ) : (
        <input
          {...shared}
          type={type}
          onChange={(event) => onChange(event.target.value)}
          className={INPUT_CLASS_NAME}
        />
      )}
      {hint ? (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** 반복 항목 버튼의 data-testid 앞부분. 번호까지 넣어 `${testIdPrefix}-up` 처럼 쓴다. */
type ItemTestIdPrefix =
  | `graduation-snap-${"package" | "step" | "notice"}-${number}`
  | `graduation-snap-package-${number}-detail-${number}`;

type ItemControlsProps = {
  testIdPrefix: ItemTestIdPrefix;
  /** 스크린리더에 읽힐 항목 이름(예: "패키지 2") */
  itemLabel: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
};

/** 반복 항목의 위로 · 아래로 · 삭제 버튼. */
export function ItemControls({
  testIdPrefix,
  itemLabel,
  index,
  count,
  disabled,
  onMove,
  onRemove,
}: ItemControlsProps) {
  return (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      <button
        type="button"
        className={SMALL_BUTTON_CLASS_NAME}
        onClick={() => onMove(-1)}
        disabled={disabled || index === 0}
        aria-label={`${itemLabel} 위로`}
        data-testid={`${testIdPrefix}-up`}
      >
        위로
      </button>
      <button
        type="button"
        className={SMALL_BUTTON_CLASS_NAME}
        onClick={() => onMove(1)}
        disabled={disabled || index === count - 1}
        aria-label={`${itemLabel} 아래로`}
        data-testid={`${testIdPrefix}-down`}
      >
        아래로
      </button>
      <button
        type="button"
        className={DANGER_SMALL_BUTTON_CLASS_NAME}
        onClick={onRemove}
        disabled={disabled}
        aria-label={`${itemLabel} 삭제`}
        data-testid={`${testIdPrefix}-remove`}
      >
        삭제
      </button>
    </div>
  );
}

type FormSectionProps = {
  eyebrow: string;
  title: string;
  description?: string;
  children: ReactNode;
  "data-testid"?: string;
};

/** 공개 페이지의 한 구역에 대응하는 편집 묶음. */
export function FormSection({
  eyebrow,
  title,
  description,
  children,
  "data-testid": testId,
}: FormSectionProps) {
  return (
    <section
      className="rounded-lg border border-hairline bg-surface p-6 md:p-8"
      data-testid={testId}
    >
      <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
        {eyebrow}
      </p>
      <h2 className="mt-1 text-lg font-bold text-ink md:text-xl">{title}</h2>
      {description ? (
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">{description}</p>
      ) : null}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  );
}
