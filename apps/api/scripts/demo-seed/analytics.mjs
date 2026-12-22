import { createRandom } from "./random.mjs";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const KST_OFFSET = 9 * 60 * MINUTE;
const DAYS = 60;

/** 그 시각이 속한 한국 날짜의 0시 */
export const kstDayStart = (timestamp) =>
  Math.floor((timestamp + KST_OFFSET) / DAY) * DAY - KST_OFFSET;

// 일 ~ 토. 주말에는 줄고 월요일에 가장 많다.
const WEEKDAY_FACTOR = [0.85, 1.15, 1.05, 1, 1.05, 0.95, 0.7];
// 0시 ~ 23시. 점심과 밤에 몰린다.
const HOUR_WEIGHT = [
  5, 3, 1, 0.5, 0.3, 0.4, 0.8, 2, 4, 5, 6, 7, 9, 8, 6, 6, 6, 7, 8, 8, 9, 11, 11,
  8,
].map((weight, hour) => [hour, weight]);
const REFERRERS = [
  ["direct", 30],
  ["instagram.com", 27],
  ["google.com", 20],
  ["search.naver.com", 13],
  ["naver.com", 5],
  ["yonsei.ac.kr", 5],
];
const DEVICES = [
  ["mobile", 66],
  ["desktop", 29],
  ["tablet", 5],
];
const SESSION_LENGTHS = [
  [1, 42],
  [2, 22],
  [3, 16],
  [4, 10],
  [5, 6],
  [7, 4],
];

/**
 * 최근 60일의 방문. 이벤트를 먼저 만들고 나머지 통계 표(page_views·page_view_entries·view_counts)는
 * 모두 이벤트를 세어 만든다. 그래야 화면마다 숫자가 맞는다.
 *
 * contents: { type, id, createdAt, startDate, endDate }[]
 */
export const buildAnalytics = ({ now, contents }) => {
  const random = createRandom("analytics");
  const visitors = [];
  const events = [];
  const today = kstDayStart(now);

  const pickContent = (type, at) =>
    random.weighted(
      contents
        .filter((item) => item.type === type && item.createdAt <= at)
        .map((item) => {
          const age = (at - item.createdAt) / DAY;
          const isShowing =
            type === "exhibition" &&
            at >= item.startDate - 7 * DAY &&
            at <= item.endDate + 3 * DAY;
          return [item, (Math.exp(-age / 90) + 0.06) * (isShowing ? 4 : 1)];
        }),
    );
  const pickPage = (at, homeChance) => {
    if (random.chance(homeChance)) {
      return { type: "home", id: "home" };
    }
    return pickContent(random.chance(0.68) ? "activity" : "exhibition", at);
  };
  const pickVisitor = () => {
    if (visitors.length > 0 && random.chance(0.36)) {
      // 최근에 온 사람일수록 다시 올 가능성이 크다.
      const back = Math.floor(random.next() ** 2 * visitors.length);
      return visitors[visitors.length - 1 - back];
    }
    const visitor = {
      id: random.uuid(),
      device: random.weighted(DEVICES),
      isMember: random.chance(0.14),
    };
    visitors.push(visitor);
    return visitor;
  };

  for (let day = 0; day < DAYS; day += 1) {
    const dayStart = today - (DAYS - 1 - day) * DAY;
    const weekday = new Date(dayStart + KST_OFFSET).getUTCDay();
    const hasNewContent = contents.some(
      (item) =>
        dayStart >= kstDayStart(item.createdAt) &&
        dayStart - item.createdAt < 2 * DAY,
    );
    const isExhibitionOpen = contents.some(
      (item) =>
        item.type === "exhibition" &&
        dayStart >= item.startDate &&
        dayStart <= item.endDate,
    );
    const sessions = Math.round(
      26 *
        WEEKDAY_FACTOR[weekday] *
        (1 + day / 200) *
        (hasNewContent ? 1.35 : 1) *
        (isExhibitionOpen ? 1.7 : 1) *
        (0.85 + random.next() * 0.3),
    );

    for (let index = 0; index < sessions; index += 1) {
      const visitor = pickVisitor();
      const sessionId = random.uuid();
      const referrer = random.weighted(REFERRERS);
      const length = random.weighted(SESSION_LENGTHS);
      let at =
        dayStart +
        random.weighted(HOUR_WEIGHT) * 60 * MINUTE +
        random.int(0, 60 * MINUTE - 1);
      let page = pickPage(at, referrer === "instagram.com" ? 0.35 : 0.65);

      for (let step = 0; step < length; step += 1) {
        const engagedMs = Math.round(
          (page.type === "home" ? 9_000 : 21_000) *
            Math.exp((random.next() + random.next() - 1) * 1.6),
        );
        // 아직 오지 않은 시각의 방문은 만들지 않는다(오늘은 지금까지만).
        if (at + engagedMs >= now) {
          break;
        }
        events.push({
          id: random.uuid(),
          visitor_id: visitor.id,
          session_id: sessionId,
          visited_at: at,
          page_type: page.type,
          resource_id: page.id,
          referrer_host: step === 0 ? referrer : null,
          device: visitor.device,
          is_member: visitor.isMember ? 1 : 0,
          // 탭을 바로 닫아 체류 시간이 오지 않은 방문도 조금 있다.
          engaged_ms: random.chance(0.04) ? null : engagedMs,
        });
        at += engagedMs + random.int(1_000, 6_000);
        const previous = page;
        do {
          page = pickPage(at, previous.type === "home" ? 0 : 0.25);
        } while (page.id === previous.id);
      }
    }
  }
  events.sort((a, b) => a.visited_at - b.visited_at);

  const pageViews = new Map();
  const entries = new Map();
  const viewCounts = new Map();
  for (const event of events) {
    const bucket = kstDayStart(event.visited_at);
    const viewId = `daily:${event.page_type}:${event.resource_id}:${bucket}`;
    const view = pageViews.get(viewId) ?? {
      id: viewId,
      page_type: event.page_type,
      resource_id: event.resource_id,
      view_count: 0,
      visited_at: bucket,
    };
    view.view_count += 1;
    pageViews.set(viewId, view);

    const total = viewCounts.get(event.resource_id) ?? {
      resource_type: event.page_type,
      resource_id: event.resource_id,
      view_count: 0,
      created_at: event.visited_at,
      updated_at: event.visited_at,
    };
    total.view_count += 1;
    total.updated_at = event.visited_at;
    viewCounts.set(event.resource_id, total);

    if (event.referrer_host === null) {
      continue;
    }
    for (const [dimension, value] of [
      ["referrer", event.referrer_host],
      ["device", event.device],
    ]) {
      const entryId = `daily:${dimension}:${value}:${bucket}`;
      const entry = entries.get(entryId) ?? {
        id: entryId,
        dimension,
        value,
        entry_count: 0,
        visited_at: bucket,
      };
      entry.entry_count += 1;
      entries.set(entryId, entry);
    }
  }

  return {
    analytics_events: events,
    page_views: [...pageViews.values()],
    page_view_entries: [...entries.values()],
    view_counts: [...viewCounts.values()],
  };
};
