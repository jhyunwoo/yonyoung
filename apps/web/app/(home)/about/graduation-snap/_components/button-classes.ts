/*
  졸업스냅 두 페이지의 버튼 모양. 홈의 "활동 아카이브 보기"(채움)·"사진 동아리 활동 소개"(테두리)와
  같은 클래스이고, 긴 한글 문구가 두 줄이 될 때 단어 중간에서 끊기지 않게만 덧붙였다.
  ("use client" 모듈의 문자열은 서버 컴포넌트에서 읽을 수 없어 따로 둔다.)
*/
const BUTTON_LAYOUT_CLASS = "justify-center text-center break-keep";

export const PRIMARY_BUTTON_CLASS = `pressable inline-flex border border-(--surface-strong-border) bg-(--accent) px-6 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-(--accent-foreground) transition hover:opacity-90 ${BUTTON_LAYOUT_CLASS}`;

export const SECONDARY_BUTTON_CLASS = `pressable inline-flex border border-(--surface-strong-border) px-6 py-3 text-sm font-semibold uppercase tracking-[0.08em] text-(--text-primary) transition hover:bg-(--text-primary) hover:text-(--bg-primary) ${BUTTON_LAYOUT_CLASS}`;

/** 신청 마감 뒤 신청 버튼 자리. 링크가 아니므로 hover·누름 반응이 없다. */
export const CLOSED_BUTTON_CLASS = `inline-flex border border-(--surface-border) bg-(--surface-muted) px-6 py-3 text-sm font-semibold tracking-[0.08em] text-(--text-muted) ${BUTTON_LAYOUT_CLASS}`;
