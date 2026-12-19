import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SITE_SETTINGS } from "@yonyoung/contracts";
import { createSiteSettingsRepository } from "../features/site-settings/site-settings.repository";

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "default",
  ...DEFAULT_SITE_SETTINGS,
  // DB 칸은 JSON 배열 문자열이다.
  homeHeroExhibitionIds: "[]",
  homeHeroItems: "[]",
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const createDb = (batchResult: unknown[]) => {
  const chain = () => {
    const query: Record<string, unknown> = {};
    for (const method of ["from", "where", "limit", "values", "onConflictDoUpdate"]) {
      query[method] = () => query;
    }
    return query;
  };
  const batch = vi.fn(async () => batchResult);
  return {
    batch,
    db: {
      query: { siteSettings: { findFirst: vi.fn(async () => row()) } },
      select: vi.fn(chain),
      insert: vi.fn(chain),
      batch,
    },
  };
};

describe("site settings repository", () => {
  it("저장과 같은 batch 안의 직전·직후 조회로 실제로 바뀐 항목만 돌려준다", async () => {
    // 동시 저장으로 직전 값이 이미 "다른은행"으로 바뀐 상황: 요청을 보낸 폼이 본 값이 아니라
    // 트랜잭션이 실제로 덮어쓴 값을 기준으로 비교해야 한다.
    const { db, batch } = createDb([
      [row({ donateBankName: "다른은행", donateAccountHolder: "연영회" })],
      undefined,
      [row({ donateBankName: "테스트은행", donateAccountHolder: "연영회" })],
    ]);
    const repository = createSiteSettingsRepository(db as never);

    const result = await repository.updateSiteSettings({
      donateBankName: "테스트은행",
      donateAccountHolder: "연영회",
    });

    expect(batch).toHaveBeenCalledTimes(1);
    expect((batch.mock.calls[0] as unknown as [unknown[]])[0]).toHaveLength(3);
    expect(result.settings.donateBankName).toBe("테스트은행");
    expect(result.changedFields).toEqual(["donateBankName"]);
  });

  it("값이 그대로면 바뀐 항목이 없다", async () => {
    const { db } = createDb([[row()], undefined, [row()]]);
    const repository = createSiteSettingsRepository(db as never);

    const result = await repository.updateSiteSettings({
      donateBankName: DEFAULT_SITE_SETTINGS.donateBankName,
    });

    expect(result.changedFields).toEqual([]);
  });

  it("홈 히어로 종류와 대상을 읽고, 모르는 종류는 최근 전시로 읽는다", async () => {
    const target = "40000000-0000-4000-8000-000000000001";
    const { db } = createDb([
      [row()],
      undefined,
      [row({ homeHeroType: "activity", homeHeroTargetId: target })],
    ]);
    db.query.siteSettings.findFirst.mockResolvedValueOnce(
      row({ homeHeroType: "removed_type", homeHeroTargetId: null }),
    );
    const repository = createSiteSettingsRepository(db as never);

    const settings = await repository.getSiteSettings();
    const result = await repository.updateSiteSettings({
      homeHeroType: "activity",
      homeHeroTargetId: target,
    });

    expect(settings.homeHeroType).toBe("latest_exhibition");
    expect(result.settings).toMatchObject({
      homeHeroType: "activity",
      homeHeroTargetId: target,
    });
    expect(result.changedFields).toEqual(["homeHeroType", "homeHeroTargetId"]);
  });

  it("홈 히어로 전시 목록을 JSON 배열로 저장하고 순서대로 읽는다", async () => {
    const first = "40000000-0000-4000-8000-000000000002";
    const second = "40000000-0000-4000-8000-000000000001";
    const stored = JSON.stringify([first, second]);
    const { db } = createDb([
      [row({ homeHeroType: "exhibition", homeHeroExhibitionIds: stored })],
      undefined,
      [row({ homeHeroType: "exhibition", homeHeroExhibitionIds: stored })],
    ]);
    const insertedValues: unknown[] = [];
    const conflictSets: unknown[] = [];
    db.insert.mockImplementationOnce(() => {
      const query = {
        values: (value: unknown) => {
          insertedValues.push(value);
          return query;
        },
        onConflictDoUpdate: (value: { set: unknown }) => {
          conflictSets.push(value.set);
          return query;
        },
      };
      return query;
    });
    const repository = createSiteSettingsRepository(db as never);

    const result = await repository.updateSiteSettings({
      homeHeroType: "exhibition",
      homeHeroTargetId: null,
      homeHeroExhibitionIds: [first, second],
    });

    expect(insertedValues[0]).toMatchObject({ homeHeroExhibitionIds: stored });
    expect(conflictSets[0]).toMatchObject({ homeHeroExhibitionIds: stored });
    expect(result.settings.homeHeroExhibitionIds).toEqual([first, second]);
    // 배열은 값으로 비교한다 — 같은 목록이면 바뀐 항목이 아니다.
    expect(result.changedFields).toEqual([]);
  });

  it("깨진 홈 히어로 전시 목록은 빈 목록으로 읽는다", async () => {
    const { db } = createDb([]);
    db.query.siteSettings.findFirst.mockResolvedValueOnce(
      row({ homeHeroExhibitionIds: "not-json" }),
    );
    const repository = createSiteSettingsRepository(db as never);

    expect((await repository.getSiteSettings()).homeHeroExhibitionIds).toEqual([]);
  });

  it("직접 고르기 목록을 JSON 배열로 저장하고 순서대로 읽는다", async () => {
    const items = [
      { type: "activity", id: "20000000-0000-4000-8000-000000000001" },
      { type: "graduation_snap" },
      { type: "exhibition", id: "40000000-0000-4000-8000-000000000001" },
    ] as const;
    const stored = JSON.stringify(items);
    const { db } = createDb([
      [row()],
      undefined,
      [row({ homeHeroType: "custom", homeHeroItems: stored })],
    ]);
    const insertedValues: unknown[] = [];
    const conflictSets: unknown[] = [];
    db.insert.mockImplementationOnce(() => {
      const query = {
        values: (value: unknown) => {
          insertedValues.push(value);
          return query;
        },
        onConflictDoUpdate: (value: { set: unknown }) => {
          conflictSets.push(value.set);
          return query;
        },
      };
      return query;
    });
    const repository = createSiteSettingsRepository(db as never);

    const result = await repository.updateSiteSettings({
      homeHeroType: "custom",
      homeHeroTargetId: null,
      homeHeroExhibitionIds: [],
      homeHeroItems: [...items],
    });

    expect(insertedValues[0]).toMatchObject({ homeHeroItems: stored });
    expect(conflictSets[0]).toMatchObject({ homeHeroItems: stored });
    expect(result.settings.homeHeroItems).toEqual(items);
    expect(result.changedFields).toEqual(["homeHeroType", "homeHeroItems"]);
  });

  it("깨진 직접 고르기 목록은 빈 목록으로, 모양이 틀린 항목은 빼고 읽는다", async () => {
    const { db } = createDb([]);
    db.query.siteSettings.findFirst
      .mockResolvedValueOnce(row({ homeHeroItems: "not-json" }))
      .mockResolvedValueOnce(
        row({
          homeHeroItems: JSON.stringify([
            { type: "notice", id: "x" },
            { type: "exhibition" },
            "exhibition",
            { type: "graduation_snap" },
          ]),
        }),
      );
    const repository = createSiteSettingsRepository(db as never);

    expect((await repository.getSiteSettings()).homeHeroItems).toEqual([]);
    expect((await repository.getSiteSettings()).homeHeroItems).toEqual([
      { type: "graduation_snap" },
    ]);
  });
});
