import { describe, expect, it } from "vitest";

import { apiVisitorInsightsSchema } from "@yonyoung/contracts/schemas";
import {
  DEFAULT_SITE_SETTINGS,
  apiSiteSettingsSchema,
  apiUpdateSiteSettingsInputSchema,
} from "@yonyoung/contracts/site-settings";

const EXHIBITION_ID = "40000000-0000-4000-8000-000000000001";
const EXHIBITION_ID_2 = "40000000-0000-4000-8000-000000000002";
const ACTIVITY_ID = "20000000-0000-4000-8000-000000000001";

describe("shared/contracts/api-schemas", () => {
  it("accepts donateAccountNumber with digits and dashes up to 50 chars", () => {
    const validAccountNumber = `${"1234-".repeat(9)}12345`; // length 50

    const parsed = apiUpdateSiteSettingsInputSchema.parse({
      donateAccountNumber: validAccountNumber,
    });

    expect(parsed.donateAccountNumber).toBe(validAccountNumber);
  });

  it("rejects donateAccountNumber longer than 50 chars", () => {
    const tooLongAccountNumber = `${"1234-".repeat(10)}1`; // length 51

    const parsed = apiUpdateSiteSettingsInputSchema.safeParse({
      donateAccountNumber: tooLongAccountNumber,
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects donateAccountNumber containing characters other than digits and dash", () => {
    const parsed = apiUpdateSiteSettingsInputSchema.safeParse({
      donateAccountNumber: "123-45A-678",
    });

    expect(parsed.success).toBe(false);
  });

  it("사이트 설정 부분 수정은 홈 히어로 기본값을 끼워 넣지 않는다", () => {
    expect(
      apiUpdateSiteSettingsInputSchema.parse({ footerPhone: "010-0000-0000" }),
    ).toEqual({ footerPhone: "010-0000-0000" });
  });

  it("홈 히어로 필드가 없는 이전 응답은 최신 전시로 읽는다", () => {
    const legacy: Record<string, unknown> = { ...DEFAULT_SITE_SETTINGS };
    delete legacy.homeHeroType;
    delete legacy.homeHeroTargetId;
    delete legacy.homeHeroExhibitionIds;
    delete legacy.homeHeroItems;

    expect(apiSiteSettingsSchema.parse(legacy)).toMatchObject({
      homeHeroType: "latest_exhibition",
      homeHeroTargetId: null,
      homeHeroExhibitionIds: [],
      homeHeroItems: [],
    });
  });

  it.each([
    [{ homeHeroType: "latest_exhibition", homeHeroTargetId: null }, true],
    [
      {
        homeHeroType: "latest_exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
      },
      true,
    ],
    [{ homeHeroType: "graduation_snap", homeHeroTargetId: null }, true],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXHIBITION_ID],
      },
      true,
    ],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXHIBITION_ID_2, EXHIBITION_ID],
      },
      true,
    ],
    [{ homeHeroType: "activity", homeHeroTargetId: ACTIVITY_ID }, true],
    // 전시는 이제 목록으로 고른다. 예전처럼 대상 id 하나로 보내면 거절한다.
    [{ homeHeroType: "exhibition", homeHeroTargetId: EXHIBITION_ID }, false],
    [{ homeHeroType: "exhibition", homeHeroTargetId: null }, false],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
      },
      false,
    ],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: ["exhibition-1"],
      },
      false,
    ],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXHIBITION_ID, EXHIBITION_ID],
      },
      false,
    ],
    [
      {
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: Array.from(
          { length: 11 },
          (_, index) =>
            `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        ),
      },
      false,
    ],
    [
      {
        homeHeroType: "activity",
        homeHeroTargetId: ACTIVITY_ID,
        homeHeroExhibitionIds: [EXHIBITION_ID],
      },
      false,
    ],
    [{ homeHeroExhibitionIds: [EXHIBITION_ID] }, false],
    [{ homeHeroType: "activity", homeHeroTargetId: "act-1" }, false],
    [{ homeHeroType: "activity", homeHeroTargetId: "" }, false],
    [
      { homeHeroType: "graduation_snap", homeHeroTargetId: EXHIBITION_ID },
      false,
    ],
    [{ homeHeroType: "exhibition" }, false],
    [{ homeHeroTargetId: null }, false],
    // 직접 고르기: 전시·활동·졸업스냅을 섞어 순서대로 고른다.
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "activity", id: ACTIVITY_ID },
          { type: "graduation_snap" },
          { type: "exhibition", id: EXHIBITION_ID },
        ],
      },
      true,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
        homeHeroItems: [{ type: "graduation_snap" }],
      },
      true,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: Array.from({ length: 10 }, (_, index) => ({
          type: "exhibition",
          id: `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        })),
      },
      true,
    ],
    [{ homeHeroType: "custom", homeHeroTargetId: null }, false],
    [
      { homeHeroType: "custom", homeHeroTargetId: null, homeHeroItems: [] },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: Array.from({ length: 11 }, (_, index) => ({
          type: "exhibition",
          id: `40000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
        })),
      },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "exhibition", id: EXHIBITION_ID },
          { type: "exhibition", id: EXHIBITION_ID },
        ],
      },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "graduation_snap" },
          { type: "graduation_snap" },
        ],
      },
      false,
    ],
    // 종류가 다르면 같은 id 라도 다른 항목이다.
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [
          { type: "exhibition", id: EXHIBITION_ID },
          { type: "activity", id: EXHIBITION_ID },
        ],
      },
      true,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "exhibition", id: "exhibition-1" }],
      },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "notice", id: EXHIBITION_ID }],
      },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: ACTIVITY_ID,
        homeHeroItems: [{ type: "activity", id: ACTIVITY_ID }],
      },
      false,
    ],
    [
      {
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXHIBITION_ID],
        homeHeroItems: [{ type: "exhibition", id: EXHIBITION_ID }],
      },
      false,
    ],
    [
      {
        homeHeroType: "latest_exhibition",
        homeHeroTargetId: null,
        homeHeroItems: [{ type: "graduation_snap" }],
      },
      false,
    ],
    [{ homeHeroItems: [{ type: "graduation_snap" }] }, false],
    [{ homeHeroType: "notice", homeHeroTargetId: null }, false],
  ])("홈 히어로 입력 %j 의 검증 결과는 %s 이다", (input, expected) => {
    expect(apiUpdateSiteSettingsInputSchema.safeParse(input).success).toBe(
      expected,
    );
  });

  it("방문자 인사이트 스키마는 코호트의 null 칸과 이탈 노드를 받는다", () => {
    const parsed = apiVisitorInsightsSchema.safeParse({
      range: {
        from: "2026-10-01",
        to: "2026-10-07",
        days: 7,
        granularity: "day",
      },
      previousRange: { from: "2026-09-24", to: "2026-09-30" },
      eventsTrackedSince: null,
      segmented: false,
      truncated: false,
      summary: {
        views: 0,
        visitors: 0,
        sessions: 0,
        pagesPerSession: 0,
        avgSessionMs: 0,
        bounceRate: 0,
        unmeasuredSessions: 0,
        newVisitors: 0,
        returningVisitors: 0,
        prev: {
          views: 0,
          visitors: 0,
          sessions: 0,
          pagesPerSession: 0,
          avgSessionMs: 0,
          bounceRate: 0,
        },
      },
      trend: [],
      hourly: [],
      referrerFlow: [],
      pathFlow: [{ step: 1, from: "home", to: "exit", sessions: 1 }],
      content: [],
      devices: [],
      audience: { member: 0, external: 0 },
      depth: [],
      duration: [],
      cohorts: [{ week: "2026-09-28", size: 1, retention: [1, null] }],
      referrerOptions: [],
    });
    expect(parsed.success).toBe(true);
  });
});
