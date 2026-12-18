/**
 * 공개 사이트에서 여러 페이지가 같이 쓰는 클래스 묶음.
 *
 * 매그넘 갤러리 테마의 위계를 한국어에 맞춘 것이다(app/(home)/DESIGN.md 참고).
 *   - 제목은 500(medium), 본문은 400 — 굵게(600/700) 쓰지 않는다
 *   - 라벨과 버튼은 500 대문자. 한글에는 대문자가 없으니 라틴 라벨에서만 차이가 난다
 *   - 색은 전부 토큰 변수라 다크 모드가 따라온다
 *   - 글자 크기는 네 단계뿐이다: ① 제목 ② 소제목 ③ 본문 text-base ④ 작은 글씨 text-sm.
 *     ③ · ④ 의 행간은 globals.css 의 @theme 이 정한다(1.75 · 1.5)
 *
 * 예전에는 같은 버튼 클래스 문자열이 파일마다 복붙돼 있었다.
 */

/**
 * ① 제목 — 페이지 h1, 홈 "연영회", 홈 전면 사진 히어로 제목. 색은 붙이지 않는다
 * (히어로 제목은 사진 위 흰 글자라서). 제목 요소에는 `pageTitleClass` 를 쓴다.
 */
export const titleTypeClass =
  "text-[2.25rem] leading-[1.15] font-medium tracking-[-0.01em] md:text-[3rem]";

/** ① 제목 + 잉크 색 — 페이지 h1 */
export const pageTitleClass = `${titleTypeClass} text-(--text-primary)`;

/**
 * ② 소제목 — 섹션 제목, 사진·글 행 제목, 사진 카드 제목, 블록 제목.
 * 색은 붙이지 않는다. 잉크 색까지 필요하면 `sectionHeadingClass` 를 쓴다.
 */
export const subheadingTypeClass =
  "text-[1.5rem] leading-[1.3] font-medium tracking-[-0.01em] md:text-[1.75rem]";

/** 블록 위에 얹는 작은 대문자 라벨 (Latest Activities, Archive …) */
export const eyebrowClass =
  "text-sm font-medium uppercase tracking-[0.08em] text-(--text-muted)";

const buttonBaseClass =
  "pressable inline-flex min-h-12 items-center justify-center gap-2 border-2 px-7 text-sm font-medium uppercase tracking-[0.04em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary) md:min-h-13 md:px-10";

/** 한 화면에 하나뿐인 주 버튼 — 채움 */
export const buttonPrimaryClass = `${buttonBaseClass} border-(--accent) bg-(--accent) text-(--accent-foreground) hover:opacity-80`;

/**
 * 보조 버튼 — 매그넘의 tertiary 버튼(2px 테두리, hover 시 반전).
 * 테두리를 --surface-strong-border 가 아니라 글자색으로 그린다: 다크 모드에서
 * strong-border 는 3:1 에 못 미쳐 버튼 경계가 사라진다(DESIGN.md 대비 표).
 */
export const buttonOutlineClass = `${buttonBaseClass} border-(--text-primary) text-(--text-primary) hover:bg-(--text-primary) hover:text-(--bg-primary)`;

/**
 * 카드 전체가 링크일 때 안에 두는 "버튼 모양" 표시. 실제 링크는 바깥 `group` 이고
 * 이것은 장식이라 hover 반전도 group 기준이다.
 */
export const groupButtonLabelClass =
  "inline-flex min-h-12 items-center border-2 border-(--text-primary) px-7 text-sm font-medium uppercase tracking-[0.04em] text-(--text-primary) transition-colors duration-200 group-hover:bg-(--text-primary) group-hover:text-(--bg-primary) md:min-h-13 md:px-10";

/** 본문 속 글자 링크 */
export const textLinkClass =
  "inline-flex min-h-11 items-center text-sm font-medium text-(--text-primary) underline decoration-1 underline-offset-[6px] transition-colors hover:text-(--text-muted)";

/** ② 소제목 + 잉크 색 (섹션 h2, 블록 h3) */
export const sectionHeadingClass = `${subheadingTypeClass} text-(--text-primary)`;

/** 상세 페이지 위의 "목록으로 돌아가기" */
export const backLinkClass =
  "inline-flex min-h-11 items-center gap-2 text-sm font-medium text-(--text-muted) transition-colors hover:text-(--text-primary) focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--text-primary)";
