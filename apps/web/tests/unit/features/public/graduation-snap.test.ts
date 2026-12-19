import { describe, expect, it } from "vitest";
import {
  formatGraduationSnapPeriod,
  isGraduationSnapApplyClosed,
} from "@/features/public/model/graduation-snap";

const at = (isoWithOffset: string) => Date.parse(isoWithOffset);

describe("isGraduationSnapApplyClosed", () => {
  it("마감일 당일에는 한국 시각으로 하루가 끝날 때까지 신청을 받는다", () => {
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2027-02-07T00:00:00+09:00")),
    ).toBe(false);
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2027-02-07T23:59:59.999+09:00")),
    ).toBe(false);
  });

  it("마감일 다음 날 한국 시각 0시부터 마감이다", () => {
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2027-02-08T00:00:00+09:00")),
    ).toBe(true);
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2027-03-01T12:00:00+09:00")),
    ).toBe(true);
  });

  it("브라우저 시간대가 아니라 한국 시각으로 판단한다", () => {
    // 한국 2027-02-08 00:30 = UTC 2027-02-07 15:30. UTC 날짜로는 아직 마감일이다.
    expect(isGraduationSnapApplyClosed("2027-02-07", at("2027-02-07T15:30:00Z"))).toBe(
      true,
    );
    // 한국 2027-02-07 23:30 = 미국 서부 2027-02-07 06:30. 어느 쪽에서 보든 아직 신청 기간이다.
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2027-02-07T06:30:00-08:00")),
    ).toBe(false);
  });

  it("마감일 전에는 열려 있다", () => {
    expect(
      isGraduationSnapApplyClosed("2027-02-07", at("2026-12-16T09:00:00+09:00")),
    ).toBe(false);
  });

  it("날짜를 읽을 수 없으면 신청 버튼을 막지 않는다", () => {
    expect(isGraduationSnapApplyClosed("2027.02.07", at("2030-01-01T00:00:00Z"))).toBe(
      false,
    );
    expect(isGraduationSnapApplyClosed("", at("2030-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("formatGraduationSnapPeriod", () => {
  it("시안처럼 점으로 구분한 기간 문구를 만든다", () => {
    expect(formatGraduationSnapPeriod("2026-12-15", "2027-02-07")).toBe(
      "2026.12.15 - 2027.02.07",
    );
  });
});
