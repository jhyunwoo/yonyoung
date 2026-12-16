import {
  buttonOutlineClass,
  buttonPrimaryClass,
} from "@/app/(home)/_components/public-ui";

/*
  졸업스냅 두 페이지의 버튼 모양. 공개 사이트 공통 버튼(public-ui.ts)에 긴 한글 문구가 두 줄이
  될 때 가운데 정렬되도록만 덧붙였다(단어 단위 줄바꿈은 body 의 keep-all 이 맡는다).
  ("use client" 모듈의 문자열은 서버 컴포넌트에서 읽을 수 없어 따로 둔다.)
*/
const BUTTON_LAYOUT_CLASS = "text-center";

export const PRIMARY_BUTTON_CLASS = `${buttonPrimaryClass} ${BUTTON_LAYOUT_CLASS}`;

export const SECONDARY_BUTTON_CLASS = `${buttonOutlineClass} ${BUTTON_LAYOUT_CLASS}`;

/**
 * 신청 마감 뒤 신청 버튼 자리. 버튼과 같은 크기의 "흐림" 상태 표시다(DESIGN.md 상태 표시 —
 * 끝났거나 불가). 링크가 아니므로 hover·누름 반응이 없다.
 */
export const CLOSED_BUTTON_CLASS = `inline-flex min-h-12 items-center justify-center border-2 border-(--surface-border) px-7 text-sm font-medium tracking-[0.04em] text-(--text-muted) md:min-h-13 md:px-10 ${BUTTON_LAYOUT_CLASS}`;
