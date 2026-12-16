import { describe, expect, it } from "vitest";

import {
  DEFAULT_GRADUATION_SNAP,
  apiGraduationSnapSchema,
  apiUpdateGraduationSnapInputSchema,
  isGraduationSnapDate,
} from "@yonyoung/contracts/graduation-snap";

describe("graduation snap contracts", () => {
  it("시안 기본 내용은 응답 스키마와 수정 입력 스키마를 모두 통과한다", () => {
    expect(apiGraduationSnapSchema.parse(DEFAULT_GRADUATION_SNAP)).toEqual(
      DEFAULT_GRADUATION_SNAP,
    );
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse(DEFAULT_GRADUATION_SNAP)
        .success,
    ).toBe(true);
  });

  it("달력에 있는 YYYY-MM-DD 날짜만 받는다", () => {
    expect(isGraduationSnapDate("2027-02-28")).toBe(true);
    expect(isGraduationSnapDate("2028-02-29")).toBe(true);
    expect(isGraduationSnapDate("2027-02-29")).toBe(false);
    expect(isGraduationSnapDate("2027-2-1")).toBe(false);
    expect(isGraduationSnapDate("2027-02-01T00:00:00Z")).toBe(false);
  });

  it("기간은 시작일과 종료일을 함께 보내야 하고 종료일이 시작일보다 빠를 수 없다", () => {
    const onlyStart = apiUpdateGraduationSnapInputSchema.safeParse({
      applyStartDate: "2026-12-15",
    });
    const reversed = apiUpdateGraduationSnapInputSchema.safeParse({
      shootStartDate: "2027-02-14",
      shootEndDate: "2026-12-21",
    });
    const sameDay = apiUpdateGraduationSnapInputSchema.safeParse({
      shootStartDate: "2027-02-14",
      shootEndDate: "2027-02-14",
    });

    expect(onlyStart.success).toBe(false);
    expect(onlyStart.error?.issues[0]?.path).toEqual(["applyEndDate"]);
    expect(reversed.success).toBe(false);
    expect(reversed.error?.issues[0]?.path).toEqual(["shootEndDate"]);
    expect(sameDay.success).toBe(true);
  });

  it("부분 수정 입력에 기본값을 끼워 넣지 않는다", () => {
    expect(
      apiUpdateGraduationSnapInputSchema.parse({ title: " 새 제목 " }),
    ).toEqual({ title: "새 제목" });
  });

  it("신청·문의 링크와 사진 주소는 http(s)만 받는다", () => {
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        applyUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        posterImage: { imageUrl: "ftp://example.com/poster.jpg" },
      }).success,
    ).toBe(false);
  });
});
