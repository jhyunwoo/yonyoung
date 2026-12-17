import { describe, expect, it } from "vitest";
import { toHomeHeroTargetOptions } from "@/features/dashboard/settings/home-hero-options";

describe("toHomeHeroTargetOptions", () => {
  it("최근 시작한 것부터 제목과 한국 날짜로 늘어놓는다", () => {
    const options = toHomeHeroTargetOptions([
      {
        id: "old",
        title: "정기 사진전",
        startDate: Date.parse("2025-03-01T00:00:00+09:00"),
      },
      {
        id: "new",
        title: "정기 사진전",
        startDate: Date.parse("2026-03-01T00:00:00+09:00"),
      },
      // UTC 로는 전날이지만 한국 날짜로 적는다
      { id: "mid", title: "가을 출사", startDate: Date.parse("2025-09-30T15:30:00Z") },
    ]);

    expect(options).toEqual([
      { id: "new", title: "정기 사진전", dateLabel: "2026.03.01" },
      { id: "mid", title: "가을 출사", dateLabel: "2025.10.01" },
      { id: "old", title: "정기 사진전", dateLabel: "2025.03.01" },
    ]);
  });

  it("원본 배열을 바꾸지 않는다", () => {
    const items = [
      { id: "a", title: "A", startDate: 1 },
      { id: "b", title: "B", startDate: 2 },
    ];
    toHomeHeroTargetOptions(items);
    expect(items.map((item) => item.id)).toEqual(["a", "b"]);
  });
});
