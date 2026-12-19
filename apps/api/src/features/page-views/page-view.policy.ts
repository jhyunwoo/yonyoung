import type { Role } from "../../shared/authorization/types";

/**
 * 하루에 방문 단위로 기록하는 조회 수의 상한. 동아리 사이트의 정상 트래픽으로는 닿지 않는
 * 수치이며, 넘으면 그날의 유입 경로·방문 분석만 비고 조회수 집계는 계속된다.
 */
export const DAILY_DETAILED_PAGE_VIEW_LIMIT = 10_000;

/** 오늘 조회수가 상한 아래일 때만 방문 단위 기록(유입 경로·방문 이벤트)을 남긴다. */
export const allowsDetailedPageViewRecord = (todayPageViewTotal: number) =>
  todayPageViewTotal < DAILY_DETAILED_PAGE_VIEW_LIMIT;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isUuid = (value: string | undefined): value is string =>
  value !== undefined && UUID_PATTERN.test(value);

// 자바스크립트를 실행하는 크롤러(구글 렌더러 등)도 트래커를 돌린다. 방문자 지표에서만 뺀다.
const BOT_PATTERN = /bot|crawl|spider|slurp|headless|lighthouse|preview/i;

export const isBotUserAgent = (userAgent: string | undefined): boolean =>
  userAgent !== undefined && BOT_PATTERN.test(userAgent);

type AnalyticsEventIds = {
  visitorId: string;
  sessionId: string;
  pageviewId: string;
};

/** 방문 이벤트에 필요한 세 ID가 모두 UUID인지 검사한다. 상한·봇 여부는 호출하는 쪽이 판단한다. */
export const hasAnalyticsEventIds = <
  T extends Partial<Record<keyof AnalyticsEventIds, string>>,
>(
  ids: T,
): ids is T & AnalyticsEventIds =>
  isUuid(ids.visitorId) && isUuid(ids.sessionId) && isUuid(ids.pageviewId);

export const canReadPageViewStats = (role: Role): boolean =>
  role !== "unverified";
