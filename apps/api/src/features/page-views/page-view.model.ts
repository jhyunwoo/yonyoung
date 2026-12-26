export type PageViewType = "home" | "activity" | "exhibition" | "notice";

export const isEntityPageViewType = (
  pageType: PageViewType,
): pageType is "activity" | "exhibition" =>
  pageType === "activity" || pageType === "exhibition";

/**
 * Home and notice are singleton pages. Canonical IDs keep both counters
 * bounded even when older clients send an arbitrary resourceId.
 */
export const normalizePageViewResourceId = (
  pageType: PageViewType,
  resourceId: string | undefined,
): string => {
  if (pageType === "home" || pageType === "notice") {
    return pageType;
  }

  return resourceId ?? "";
};

export type PageViewDevice = "mobile" | "tablet" | "desktop";

export type ViewResourceType = "activity" | "exhibition" | "home" | "notice";

export interface ViewCountStore {
  recordView(resourceType: ViewResourceType, resourceId: string): Promise<void>;
  getViewCounts(
    resourceType: ViewResourceType,
    resourceIds: string[],
  ): Promise<Record<string, number>>;
}

export type PageViewStatsEntity = {
  totalViews: number;
  homeViews: number;
  activityViews: number;
  exhibitionViews: number;
  noticeViews: number;
  topActivities: Array<{ resourceId: string; count: number }>;
  topExhibitions: Array<{ resourceId: string; count: number }>;
  dailyTrend: Array<{ date: string; count: number }>;
};

export type DashboardPageViewStatsEntity = {
  today: {
    count: number;
    prevCount: number; // yesterday
  };
  thisWeek: {
    count: number;
    prevCount: number; // last week
  };
  dailyTrend: Array<{
    date: string;
    count: number;
  }>;
};

export type PageViewGranularity = "day" | "week" | "month";

/** 날짜는 모두 KST 기준 `YYYY-MM-DD`이며 양 끝을 포함한다. */
export type PageViewAnalyticsRange = {
  from: string;
  to: string;
  days: number;
  granularity: PageViewGranularity;
  previous: { from: string; to: string };
};

export type PageViewAnalyticsEntity = {
  range: {
    from: string;
    to: string;
    days: number;
    granularity: PageViewGranularity;
  };
  previousRange: { from: string; to: string };
  summary: {
    totalViews: number;
    prevTotalViews: number;
    dailyAverage: number;
    peak: { date: string; count: number } | null;
    entries: number;
    prevEntries: number;
  };
  trend: Array<{ bucket: string; views: number; prevViews: number }>;
  byPageType: Array<{ pageType: PageViewType; views: number }>;
  topActivities: Array<{ resourceId: string; title: string; views: number }>;
  topExhibitions: Array<{ resourceId: string; title: string; views: number }>;
  /** weekday는 월요일이 0, 일요일이 6이다. */
  weekdays: Array<{ weekday: number; averageViews: number }>;
  referrers: Array<{ host: string; entries: number }>;
  devices: Array<{ device: PageViewDevice; entries: number }>;
  entriesTrackedSince: string | null;
};

export type AnalyticsEventRow = {
  id: string;
  visitorId: string;
  sessionId: string;
  visitedAt: number;
  pageType: PageViewType;
  resourceId: string;
  referrerHost: string | null;
  device: PageViewDevice;
  isMember: boolean;
  engagedMs: number | null;
};

export type NewAnalyticsEvent = Omit<AnalyticsEventRow, "engagedMs">;

export type InsightsSegment = {
  audience: "all" | "external" | "member";
  device: "all" | PageViewDevice;
  /** "all" | "direct" | "other" | 정규화된 호스트명 */
  referrer: string;
  landing: "all" | PageViewType;
};

export type InsightsCore = {
  views: number;
  visitors: number;
  sessions: number;
  pagesPerSession: number;
  avgSessionMs: number;
  /** 0..1 */
  bounceRate: number;
};

export type DepthBucket = "1" | "2" | "3" | "4" | "5+";
export type DurationBucket =
  "<10s" | "10-30s" | "30s-1m" | "1-3m" | "3-10m" | "10m+";

export type VisitorInsightsEntity = {
  range: {
    from: string;
    to: string;
    days: number;
    granularity: PageViewGranularity;
  };
  previousRange: { from: string; to: string };
  eventsTrackedSince: string | null;
  segmented: boolean;
  /** 이벤트가 읽기 상한을 넘어 최신 것만 집계했는지 */
  truncated: boolean;
  summary: InsightsCore & {
    unmeasuredSessions: number;
    newVisitors: number;
    returningVisitors: number;
    prev: InsightsCore;
  };
  trend: Array<{
    bucket: string;
    views: number;
    visitors: number;
    sessions: number;
    avgSessionMs: number;
    newVisitors: number;
    returningVisitors: number;
    prevViews: number;
    prevVisitors: number;
    prevSessions: number;
    prevAvgSessionMs: number;
    collected: boolean;
  }>;
  hourly: Array<{ weekday: number; hour: number; views: number }>;
  referrerFlow: Array<{
    referrer: string;
    landing: PageViewType;
    sessions: number;
  }>;
  pathFlow: Array<{
    step: 1 | 2;
    from: PageViewType;
    to: PageViewType | "exit";
    sessions: number;
  }>;
  content: Array<{
    pageType: PageViewType;
    resourceId: string;
    title: string | null;
    views: number;
    visitors: number;
    avgEngagedMs: number | null;
    entries: number;
    bounceRate: number | null;
  }>;
  devices: Array<{ device: PageViewDevice; sessions: number }>;
  audience: { member: number; external: number };
  depth: Array<{ bucket: DepthBucket; sessions: number }>;
  duration: Array<{ bucket: DurationBucket; sessions: number }>;
  cohorts: Array<{
    week: string;
    size: number;
    retention: Array<number | null>;
  }>;
  referrerOptions: string[];
};

export type PageViewRepository = {
  isActiveViewResource: (
    pageType: PageViewType,
    resourceId: string | undefined,
  ) => Promise<boolean>;
  /** 오늘(KST) 방문 단위 기록 한 건을 예약하고 오늘의 예약 수를 준다. 상한에 닿았으면 null. */
  reserveDetailedPageView: (dailyLimit: number) => Promise<number | null>;
  recordPageView: (
    pageType: PageViewType,
    resourceId: string | undefined,
  ) => Promise<void>;
  recordPageViewEntry: (input: {
    referrerHost: string;
    device: PageViewDevice;
  }) => Promise<void>;
  getPageViewStats: () => Promise<PageViewStatsEntity>;
  getDashboardPageViewStats: () => Promise<DashboardPageViewStatsEntity>;
  getPageViewAnalytics: (
    range: PageViewAnalyticsRange,
  ) => Promise<PageViewAnalyticsEntity>;
};

export type VisitorEventRepository = {
  recordAnalyticsEvent: (event: NewAnalyticsEvent) => Promise<void>;
  recordEngagement: (input: {
    pageviewId: string;
    visitorId: string;
    engagedMs: number;
    nowMs: number;
  }) => Promise<void>;
  getVisitorInsights: (
    range: PageViewAnalyticsRange,
    segment: InsightsSegment,
  ) => Promise<VisitorInsightsEntity>;
};
