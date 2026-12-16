/**
 * 졸업스냅 공개 페이지의 날짜 계산.
 *
 * 날짜는 계약이 보장하는 `YYYY-MM-DD` 문자열이고, 연영회 일정이라 한국 시각(Asia/Seoul)으로 읽는다.
 * 한국은 서머타임이 없어 +09:00 고정 오프셋으로 계산해도 1년 내내 같다.
 */

const KOREA_UTC_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD`(한국 날짜)가 시작되는 순간의 UTC 타임스탬프. 형식이 틀리면 null이다. */
const readKoreaDayStartMs = (date: string): number | null => {
  const match = DATE_PATTERN.exec(date);
  if (!match) {
    return null;
  }

  const [, year, month, day] = match.map(Number);
  return Date.UTC(year!, month! - 1, day!) - KOREA_UTC_OFFSET_MS;
};

/**
 * 신청이 끝났는지. 신청 마감일 하루가 한국 시각으로 다 지나야(다음 날 0시부터) 마감이다.
 * 날짜를 읽을 수 없으면 신청 버튼을 막지 않는다 — 잘못 막으면 신청자를 놓친다.
 */
export const isGraduationSnapApplyClosed = (
  applyEndDate: string,
  nowMs: number,
): boolean => {
  const endDayStartMs = readKoreaDayStartMs(applyEndDate);
  if (endDayStartMs === null) {
    return false;
  }

  return nowMs >= endDayStartMs + DAY_MS;
};

/** `2026-12-15`, `2027-02-07` → `2026.12.15 - 2027.02.07` */
export const formatGraduationSnapPeriod = (startDate: string, endDate: string): string =>
  `${startDate.replaceAll("-", ".")} - ${endDate.replaceAll("-", ".")}`;
