import { describe, expect, it } from "vitest";
import {
  buildScheduleItems,
  formatSchedulePeriod,
  formatScheduleTiming,
} from "@/features/dashboard/model/dashboard-schedule";

const kst = (value: string): number => Date.parse(`${value}+09:00`);

const NOW = kst("2026-12-30T15:00:00");
const GENERATIONS = [{ id: "gen-59", path: "/dashboard/59%EA%B8%B0" }];

const exhibition = (id: string, start: string, end: string, generationId = "gen-59") => ({
  id,
  title: `전시 ${id}`,
  startDate: kst(`${start}T00:00:00`),
  endDate: kst(`${end}T00:00:00`),
  generationId,
});

const snap = (applyStartDate: string, applyEndDate: string, version = 1) => ({
  applyStartDate,
  applyEndDate,
  version,
});

const build = (input: Partial<Parameters<typeof buildScheduleItems>[0]>) =>
  buildScheduleItems({
    recruitingPlan: null,
    graduationSnap: null,
    exhibitions: [],
    generations: GENERATIONS,
    canManageSettings: true,
    nowMs: NOW,
    ...input,
  });

describe("buildScheduleItems", () => {
  it("진행 중인 일을 마감이 가까운 순으로, 예정된 일을 시작이 가까운 순으로 그 뒤에 둔다", () => {
    const items = build({
      recruitingPlan: {
        recruitmentStartAt: kst("2026-12-20T09:00:00"),
        recruitmentEndAt: kst("2027-01-11T18:00:00"),
      },
      graduationSnap: snap("2026-12-15", "2027-01-04"),
      exhibitions: [
        exhibition("late", "2027-02-10", "2027-02-14"),
        exhibition("soon", "2027-01-10", "2027-01-14"),
      ],
    });

    expect(items.map((item) => item.title)).toEqual([
      "졸업스냅 신청",
      "신입 모집",
      "전시 soon",
      "전시 late",
    ]);
    expect(items.map(formatScheduleTiming)).toEqual([
      "5일 남음",
      "12일 남음",
      "11일 뒤 시작",
      "42일 뒤 시작",
    ]);
  });

  it("마지막 날은 그날이 끝날 때까지 오늘 마감으로 보인다", () => {
    const input = {
      graduationSnap: snap("2026-12-01", "2026-12-30"),
      exhibitions: [exhibition("today", "2026-12-28", "2026-12-30")],
    };

    const lastMinute = build({ ...input, nowMs: kst("2026-12-30T23:59:00") });
    expect(lastMinute.map(formatScheduleTiming)).toEqual(["오늘 마감", "오늘 마감"]);
    expect(build({ ...input, nowMs: kst("2026-12-31T00:00:00") })).toEqual([]);
  });

  it("모집은 날짜가 아니라 정한 시각에 끝난다", () => {
    const recruitingPlan = {
      recruitmentStartAt: kst("2026-12-01T00:00:00"),
      recruitmentEndAt: kst("2026-12-30T18:00:00"),
    };

    expect(
      build({ recruitingPlan, nowMs: kst("2026-12-30T18:00:00") }).map(
        formatScheduleTiming,
      ),
    ).toEqual(["오늘 마감"]);
    expect(build({ recruitingPlan, nowMs: kst("2026-12-30T18:00:01") })).toEqual([]);
  });

  it("오늘 열리지만 아직 시작 전인 모집은 오늘 시작으로 보인다", () => {
    const items = build({
      recruitingPlan: {
        recruitmentStartAt: kst("2026-12-30T18:00:00"),
        recruitmentEndAt: kst("2027-01-10T18:00:00"),
      },
    });

    expect(items.map(formatScheduleTiming)).toEqual(["오늘 시작"]);
  });

  // 저장한 적이 없는 졸업스냅은 API가 예시 날짜를 준다. 그대로 쓰면 가짜 마감일이 된다.
  it("저장한 적이 없는 졸업스냅은 넣지 않는다", () => {
    expect(build({ graduationSnap: snap("2026-12-15", "2027-01-04", 0) })).toEqual([]);
  });

  it("날짜로 읽을 수 없는 졸업스냅 기간은 넣지 않는다", () => {
    expect(build({ graduationSnap: snap("미정", "2027-01-04") })).toEqual([]);
  });

  it("설정을 고칠 수 있으면 설정 화면으로, 아니면 공개 페이지로 연결한다", () => {
    const input = {
      recruitingPlan: {
        recruitmentStartAt: kst("2026-12-20T09:00:00"),
        recruitmentEndAt: kst("2027-01-11T18:00:00"),
      },
      graduationSnap: snap("2026-12-15", "2027-01-04"),
    };

    expect(build(input).map((item) => item.href)).toEqual([
      "/dashboard/settings/graduation-snap",
      "/dashboard/settings/recruiting",
    ]);
    expect(
      build({ ...input, canManageSettings: false }).map((item) => item.href),
    ).toEqual(["/about/graduation-snap", "/about/recruiting"]);
  });

  it("열 수 없는 기수의 전시는 공개 페이지로 연결한다", () => {
    const items = build({
      exhibitions: [
        exhibition("mine", "2027-01-10", "2027-01-14"),
        exhibition("other", "2027-01-11", "2027-01-14", "gen-1"),
      ],
    });

    expect(items.map((item) => item.href)).toEqual([
      "/dashboard/59%EA%B8%B0/exhibitions/mine",
      "/archive/exhibitions/other",
    ]);
  });

  it("5개까지만 보여 준다", () => {
    const exhibitions = Array.from({ length: 7 }, (_, index) =>
      exhibition(`${index}`, `2027-01-1${index}`, `2027-01-2${index}`),
    );

    expect(build({ exhibitions })).toHaveLength(5);
  });
});

describe("formatSchedulePeriod", () => {
  it("한국 날짜로 기간을 쓰고 하루짜리는 날짜 하나로 쓴다", () => {
    const [period, oneDay] = build({
      exhibitions: [
        exhibition("period", "2026-12-28", "2027-01-04"),
        exhibition("one", "2027-02-03", "2027-02-03"),
      ],
    });

    expect(formatSchedulePeriod(period!)).toBe("12월 28일 - 1월 4일");
    expect(formatSchedulePeriod(oneDay!)).toBe("2월 3일");
  });
});
