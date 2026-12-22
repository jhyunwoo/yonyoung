import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  notInArray,
  sql,
} from "drizzle-orm";
import type { DbClient } from "../../platform/db/client";
import {
  activities,
  analyticsEvents,
  analyticsPendingEngagement,
  exhibitions,
  pageViewEntries,
  pageViews,
} from "../../platform/db/schema";
import type {
  InsightsSegment,
  NewAnalyticsEvent,
  PageViewAnalyticsRange,
  VisitorEventRepository,
  PageViewDevice,
  PageViewType,
  VisitorInsightsEntity,
} from "./page-view.model";
import {
  KST_OFFSET_MS,
  addDays,
  fillDailySeries,
  kstDateStartMs,
} from "./page-view-analytics";
import { computeVisitorInsights, isSegmented } from "./visitor-insights";

type Database = DbClient;

const DAY_MS = 24 * 60 * 60 * 1000;
// 체류 전송은 페이지를 떠날 때 오므로 하루가 지난 행을 고칠 이유가 없다. 공개 엔드포인트라 갱신 범위를 좁힌다.
const ENGAGEMENT_WINDOW_MS = DAY_MS;
/** 자리 비움 탭이 평균을 부풀리지 않도록 페이지뷰 1회 체류를 자른다. */
export const MAX_ENGAGED_MS = 30 * 60 * 1000;
export const ANALYTICS_EVENT_RETENTION_MS = 731 * DAY_MS;

/**
 * 조회 시 메모리로 읽는 이벤트 상한. 공개 엔드포인트로 행을 부풀려도 대시보드가 멈추지 않게 한다.
 * 넘으면 최신 이벤트만 집계하고 응답에 truncated를 싣는다.
 */
export const MAX_INSIGHT_EVENTS = 200_000;
/**
 * 페이지뷰를 기다리는 체류 시간 행의 상한. 평소에는 두 요청의 순서가 뒤바뀐 잠깐만 남는데, 공개
 * 엔드포인트라 지어낸 pageviewId마다 행이 생긴다. 넘으면 새 행을 만들지 않는다. 가득 차면 체류
 * 전송마다 이만큼 행을 읽으므로 작게 둔다.
 */
const MAX_PENDING_ENGAGEMENTS = 500;
const CONTENT_LIMIT = 50;
// D1은 쿼리당 바인딩 변수가 100개까지다.
const TITLE_LOOKUP_CHUNK = 90;

export const createVisitorEventRepository = (
  db: Database,
  {
    maxInsightEvents = MAX_INSIGHT_EVENTS,
    maxPendingEngagements = MAX_PENDING_ENGAGEMENTS,
  }: { maxInsightEvents?: number; maxPendingEngagements?: number } = {},
): VisitorEventRepository & {
  purgePendingEngagement: (nowMs: number) => Promise<void>;
  purgeAnalyticsEventsBefore: (cutoffMs: number) => Promise<void>;
  purgePageViewEntriesBefore: (cutoffMs: number) => Promise<void>;
} => ({
  async recordAnalyticsEvent(event: NewAnalyticsEvent): Promise<void> {
    const pending = analyticsPendingEngagement;
    const pendingOfEvent = and(
      eq(pending.pageviewId, event.id),
      eq(pending.visitorId, event.visitorId),
    );
    // 한 배치로 묶어 체류 저장(recordEngagement)과 엇갈리지 않게 한다.
    await db.batch([
      db
        .insert(analyticsEvents)
        .values({ ...event, visitedAt: new Date(event.visitedAt) })
        .onConflictDoNothing({ target: analyticsEvents.id }),
      db
        .update(analyticsEvents)
        .set({
          engagedMs: sql`max(coalesce(${analyticsEvents.engagedMs}, 0), ${db
            .select({ engagedMs: pending.engagedMs })
            .from(pending)
            .where(pendingOfEvent)})`,
        })
        .where(
          and(
            eq(analyticsEvents.id, event.id),
            sql`exists ${db
              .select({ one: sql`1` })
              .from(pending)
              .where(pendingOfEvent)}`,
          ),
        ),
      db.delete(pending).where(eq(pending.pageviewId, event.id)),
    ]);
  },

  /** 클라이언트는 누적 총량을 보낸다. 큰 값만 남기므로 재전송·순서 뒤바뀜에 안전하다. */
  async recordEngagement(input: {
    pageviewId: string;
    visitorId: string;
    engagedMs: number;
    nowMs: number;
  }): Promise<void> {
    const engagedMs = Math.min(input.engagedMs, MAX_ENGAGED_MS);
    const pending = analyticsPendingEngagement;
    const updateEvent = db
      .update(analyticsEvents)
      .set({
        engagedMs: sql`max(coalesce(${analyticsEvents.engagedMs}, 0), ${engagedMs})`,
      })
      .where(
        and(
          eq(analyticsEvents.id, input.pageviewId),
          eq(analyticsEvents.visitorId, input.visitorId),
          gte(
            analyticsEvents.visitedAt,
            new Date(input.nowMs - ENGAGEMENT_WINDOW_MS),
          ),
        ),
      );
    // 상한 번째 행이 있으면 가득 찬 것이다.
    const [lastAllowedRow] = await db
      .select({ pageviewId: pending.pageviewId })
      .from(pending)
      .limit(1)
      .offset(maxPendingEngagements - 1);
    if (lastAllowedRow) {
      await updateEvent;
      return;
    }

    // 페이지뷰 행이 아직 없으면 대기 행에 남겨 두고, 있으면 바로 반영한 뒤 대기 행을 지운다.
    await db.batch([
      db
        .insert(pending)
        .values({
          pageviewId: input.pageviewId,
          visitorId: input.visitorId,
          engagedMs,
          receivedAt: new Date(input.nowMs),
        })
        .onConflictDoUpdate({
          target: pending.pageviewId,
          set: {
            engagedMs: sql`max(${pending.engagedMs}, excluded.engaged_ms)`,
            receivedAt: new Date(input.nowMs),
          },
        }),
      updateEvent,
      db.delete(pending).where(
        and(
          eq(pending.pageviewId, input.pageviewId),
          sql`exists ${db
            .select({ one: sql`1` })
            .from(analyticsEvents)
            .where(eq(analyticsEvents.id, input.pageviewId))}`,
        ),
      ),
    ]);
  },

  /** 페이지뷰가 끝내 오지 않은 대기 체류 시간(봇·검증 실패 페이지 등)을 정리한다. */
  async purgePendingEngagement(nowMs: number): Promise<void> {
    await db
      .delete(analyticsPendingEngagement)
      .where(
        lt(
          analyticsPendingEngagement.receivedAt,
          new Date(nowMs - ENGAGEMENT_WINDOW_MS),
        ),
      );
  },

  async purgeAnalyticsEventsBefore(cutoffMs: number): Promise<void> {
    await db
      .delete(analyticsEvents)
      .where(lt(analyticsEvents.visitedAt, new Date(cutoffMs)));
  },

  /**
   * 유입 경로 집계는 (일자, 호스트)마다 한 행이고 호스트는 요청이 정한다. 지우지 않으면
   * 누구나 임의 호스트로 행을 끝없이 쌓을 수 있으므로 원본 이벤트와 같은 기간만 보관한다.
   */
  async purgePageViewEntriesBefore(cutoffMs: number): Promise<void> {
    await db
      .delete(pageViewEntries)
      .where(lt(pageViewEntries.visitedAt, new Date(cutoffMs)));
  },

  async getVisitorInsights(
    range: PageViewAnalyticsRange,
    segment: InsightsSegment,
  ): Promise<VisitorInsightsEntity> {
    const previousStart = new Date(kstDateStartMs(range.previous.from));
    const currentStart = new Date(kstDateStartMs(range.from));
    const currentEnd = new Date(kstDateStartMs(addDays(range.to, 1)));
    const segmented = isSegmented(segment);
    const kstDay = sql<string>`date((${pageViews.visitedAt} + ${KST_OFFSET_MS}) / 1000, 'unixepoch')`;

    const sessionsInWindow = db
      .selectDistinct({ sessionId: analyticsEvents.sessionId })
      .from(analyticsEvents)
      .where(
        and(
          gte(analyticsEvents.visitedAt, previousStart),
          lt(analyticsEvents.visitedAt, currentEnd),
        ),
      );
    // 비교 기간 전에 시작한 세션은 뒷부분만 읽혀 시작·진입 페이지가 틀어지므로 뺀다.
    // 읽기 상한보다 먼저 빼야 상한 자리를 빼앗지 않는다.
    const sessionsStartedEarlier = db
      .selectDistinct({ sessionId: analyticsEvents.sessionId })
      .from(analyticsEvents)
      .where(
        and(
          lt(analyticsEvents.visitedAt, previousStart),
          inArray(analyticsEvents.sessionId, sessionsInWindow),
        ),
      );

    // 이벤트와 같은 상한을 둔다. 읽는 이벤트가 최신순이므로 방문자도 최근에 온 순서로 고른다.
    const visitorsInRange = db
      .select({ visitorId: analyticsEvents.visitorId })
      .from(analyticsEvents)
      .where(
        and(
          gte(analyticsEvents.visitedAt, currentStart),
          lt(analyticsEvents.visitedAt, currentEnd),
        ),
      )
      .groupBy(analyticsEvents.visitorId)
      .orderBy(desc(sql`max(${analyticsEvents.visitedAt})`))
      .limit(maxInsightEvents);

    const [eventRows, firstSeenRows, trackedRows, legacyRows] =
      await Promise.all([
        db
          .select()
          .from(analyticsEvents)
          .where(
            and(
              gte(analyticsEvents.visitedAt, previousStart),
              lt(analyticsEvents.visitedAt, currentEnd),
              notInArray(analyticsEvents.sessionId, sessionsStartedEarlier),
            ),
          )
          .orderBy(desc(analyticsEvents.visitedAt))
          .limit(maxInsightEvents + 1),
        db
          .select({
            visitorId: analyticsEvents.visitorId,
            first: sql<number>`min(${analyticsEvents.visitedAt})`,
          })
          .from(analyticsEvents)
          .where(inArray(analyticsEvents.visitorId, visitorsInRange))
          .groupBy(analyticsEvents.visitorId),
        db
          .select({
            first: sql<number | null>`min(${analyticsEvents.visitedAt})`,
          })
          .from(analyticsEvents),
        // 필터가 켜지면 합계 테이블은 나눌 수 없으므로 읽지 않는다.
        segmented
          ? Promise.resolve([] as Array<{ date: string; count: number }>)
          : db
              .select({
                date: kstDay,
                count: sql<number>`coalesce(sum(${pageViews.viewCount}), 0)`,
              })
              .from(pageViews)
              .where(
                and(
                  gte(pageViews.visitedAt, previousStart),
                  lt(pageViews.visitedAt, currentEnd),
                ),
              )
              .groupBy(kstDay),
      ]);

    const daily = legacyRows.map((row) => ({
      date: row.date,
      count: Number(row.count) || 0,
    }));
    const tracked = trackedRows[0]?.first;
    const computed = computeVisitorInsights({
      range,
      segment,
      events: eventRows.slice(0, maxInsightEvents).map((row) => ({
        ...row,
        visitedAt: row.visitedAt.getTime(),
        pageType: row.pageType as PageViewType,
        device: row.device as PageViewDevice,
      })),
      firstSeen: new Map(
        firstSeenRows.map((row) => [row.visitorId, Number(row.first)]),
      ),
      trackedSinceMs:
        tracked === null || tracked === undefined ? null : Number(tracked),
      legacy: segmented
        ? null
        : {
            current: fillDailySeries(daily, range.from, range.to),
            previous: fillDailySeries(
              daily,
              range.previous.from,
              range.previous.to,
            ),
          },
    });

    // 삭제됐거나 없는 활동·전시는 링크할 곳이 없으므로 표에서 뺀다.
    const titlesOf = async (
      table: typeof activities | typeof exhibitions,
      pageType: PageViewType,
    ) => {
      const ids = computed.content
        .filter((row) => row.pageType === pageType)
        .map((row) => row.resourceId);
      const titles = new Map<string, string>();
      for (let index = 0; index < ids.length; index += TITLE_LOOKUP_CHUNK) {
        const rows = await db
          .select({ id: table.id, title: table.title })
          .from(table)
          .where(
            and(
              inArray(table.id, ids.slice(index, index + TITLE_LOOKUP_CHUNK)),
              isNull(table.deletedAt),
            ),
          );
        for (const row of rows) titles.set(row.id, row.title);
      }
      return titles;
    };
    const [activityTitles, exhibitionTitles] = await Promise.all([
      titlesOf(activities, "activity"),
      titlesOf(exhibitions, "exhibition"),
    ]);

    return {
      ...computed,
      truncated: eventRows.length > maxInsightEvents,
      content: computed.content
        .flatMap((row): VisitorInsightsEntity["content"] => {
          if (row.pageType === "activity" || row.pageType === "exhibition") {
            const title = (
              row.pageType === "activity" ? activityTitles : exhibitionTitles
            ).get(row.resourceId);
            return title === undefined ? [] : [{ ...row, title }];
          }
          return [{ ...row, title: null }];
        })
        .slice(0, CONTENT_LIMIT),
    };
  },
});
