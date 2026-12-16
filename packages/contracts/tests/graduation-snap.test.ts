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
    const { version, ...fields } = DEFAULT_GRADUATION_SNAP;
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        ...fields,
        expectedVersion: version,
      }).success,
    ).toBe(true);
  });

  it("수정 입력은 편집을 시작할 때 읽은 버전(expectedVersion)을 반드시 받는다", () => {
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({ title: "새 제목" })
        .success,
    ).toBe(false);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        title: "새 제목",
        expectedVersion: -1,
      }).success,
    ).toBe(false);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        title: "새 제목",
        expectedVersion: 1.5,
      }).success,
    ).toBe(false);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        title: "새 제목",
        expectedVersion: 0,
      }).success,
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
      expectedVersion: 0,
      applyStartDate: "2026-12-15",
    });
    const reversed = apiUpdateGraduationSnapInputSchema.safeParse({
      expectedVersion: 0,
      shootStartDate: "2027-02-14",
      shootEndDate: "2026-12-21",
    });
    const sameDay = apiUpdateGraduationSnapInputSchema.safeParse({
      expectedVersion: 0,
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
      apiUpdateGraduationSnapInputSchema.parse({
        title: " 새 제목 ",
        expectedVersion: 3,
      }),
    ).toEqual({ title: "새 제목", expectedVersion: 3 });
  });

  it("신청·문의 링크와 사진 주소는 http(s)만 받는다", () => {
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        expectedVersion: 0,
        applyUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse({
        expectedVersion: 0,
        posterImage: { imageUrl: "ftp://example.com/poster.jpg" },
      }).success,
    ).toBe(false);
  });

  it("안내 본문의 보낸 길이는 넉넉한 상한만 본다(저장 한도는 서버가 sanitize 뒤에 잰다)", () => {
    const notice = (length: number) => ({
      expectedVersion: 0,
      notices: [{ title: "안내", bodyHtml: "가".repeat(length) }],
    });

    expect(
      apiUpdateGraduationSnapInputSchema.safeParse(notice(20_000)).success,
    ).toBe(true);
    expect(
      apiUpdateGraduationSnapInputSchema.safeParse(notice(30_001)).success,
    ).toBe(false);
  });
});
