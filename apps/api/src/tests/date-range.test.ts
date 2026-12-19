import { describe, expect, it, vi } from "vitest";
import { assertDateRangePatch } from "../shared/validation/date-range";

const MESSAGE = "종료 시각은 시작 시각보다 빠를 수 없습니다.";
const stored = {
  startDate: new Date("2026-03-01T00:00:00.000Z"),
  endDate: new Date("2026-03-31T00:00:00.000Z"),
};

describe("assertDateRangePatch", () => {
  it("시작·종료를 함께 바꾸거나 둘 다 없으면 저장된 값을 읽지 않는다", async () => {
    const loadStored = vi.fn(async () => stored);

    await assertDateRangePatch({}, loadStored, MESSAGE);
    await assertDateRangePatch(
      { startDate: 1, endDate: 2 },
      loadStored,
      MESSAGE,
    );

    expect(loadStored).not.toHaveBeenCalled();
  });

  it("한쪽만 바꾸는데 저장된 대상이 없으면 404를 던진다", async () => {
    await expect(
      assertDateRangePatch(
        { startDate: Date.parse("2026-03-10T00:00:00.000Z") },
        async () => null,
        MESSAGE,
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it("한쪽만 바꿔 기간이 뒤집히면 주어진 메시지로 400을 던진다", async () => {
    await expect(
      assertDateRangePatch(
        { startDate: Date.parse("2026-04-01T00:00:00.000Z") },
        async () => stored,
        MESSAGE,
      ),
    ).rejects.toMatchObject({ httpStatus: 400, message: MESSAGE });
  });

  it("한쪽만 바꿔도 기간이 유지되면 통과한다", async () => {
    await expect(
      assertDateRangePatch(
        { endDate: Date.parse("2026-04-01T00:00:00.000Z") },
        async () => stored,
        MESSAGE,
      ),
    ).resolves.toBeUndefined();
  });
});
