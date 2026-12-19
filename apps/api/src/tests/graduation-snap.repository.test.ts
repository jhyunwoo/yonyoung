import { describe, expect, it, vi } from "vitest";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { createGraduationSnapRepository } from "../features/graduation-snap/graduation-snap.repository";
import { sanitizeRichTextHtml } from "../shared/content/rich-text";

const POSTER = {
  imageUrl: "https://cdn.example.com/poster.jpg",
  width: 1890,
  height: 2362,
};

const row = (overrides: Record<string, unknown> = {}) => ({
  id: "default",
  ...DEFAULT_GRADUATION_SNAP,
  posterImage: null,
  featureImage: null,
  packages: JSON.stringify(DEFAULT_GRADUATION_SNAP.packages),
  deliverySteps: JSON.stringify(DEFAULT_GRADUATION_SNAP.deliverySteps),
  notices: JSON.stringify(DEFAULT_GRADUATION_SNAP.notices),
  portfolioImages: "[]",
  version: 1,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const createDb = (input: {
  findFirst?: Record<string, unknown> | undefined;
  batchResult?: unknown[];
}) => {
  const calls: { method: string; args: unknown[] }[] = [];
  const chain = () => {
    const query: Record<string, unknown> = {};
    for (const method of [
      "from",
      "where",
      "limit",
      "values",
      "set",
      "onConflictDoNothing",
    ]) {
      query[method] = (...args: unknown[]) => {
        calls.push({ method, args });
        return query;
      };
    }
    return query;
  };
  const batch = vi.fn(async () => input.batchResult ?? []);
  const insert = vi.fn(chain);
  const update = vi.fn(chain);
  const argsOf = (method: string) =>
    calls.filter((call) => call.method === method).map((call) => call.args[0]);
  return {
    batch,
    insert,
    update,
    argsOf,
    db: {
      query: {
        graduationSnapContent: {
          findFirst: vi.fn(async () => input.findFirst),
        },
      },
      select: vi.fn(chain),
      insert,
      update,
      batch,
    },
  };
};

describe("graduation snap repository", () => {
  it("저장한 적이 없으면 시안 기본 내용을 돌려준다", async () => {
    const { db } = createDb({ findFirst: undefined });
    const repository = createGraduationSnapRepository(db as never);

    const content = await repository.getGraduationSnap();

    expect(content).toEqual(DEFAULT_GRADUATION_SNAP);
    // 기본값 상수를 그대로 내주면 호출부의 수정이 다음 요청까지 번진다.
    expect(content.packages).not.toBe(DEFAULT_GRADUATION_SNAP.packages);
  });

  it("JSON 컬럼을 해석하고, 깨진 값은 그 항목만 기본값으로 둔다", async () => {
    const { db } = createDb({
      findFirst: row({
        posterImage: JSON.stringify(POSTER),
        portfolioImages: "not-json",
        deliverySteps: JSON.stringify([{ title: 1 }]),
      }),
    });
    const repository = createGraduationSnapRepository(db as never);

    const content = await repository.getGraduationSnap();

    expect(content.posterImage).toEqual(POSTER);
    expect(content.portfolioImages).toEqual([]);
    expect(content.deliverySteps).toEqual([]);
    expect(content.packages).toEqual(DEFAULT_GRADUATION_SNAP.packages);
  });

  it("처음 저장(expectedVersion 0)은 기본 내용 위에 입력을 얹어 version 1로 넣고, 이미 행이 있으면 넣지 않는다", async () => {
    const { db, batch, insert, update, argsOf } = createDb({
      batchResult: [[], undefined, [row({ posterImage: JSON.stringify(POSTER), version: 1 })]],
    });
    const repository = createGraduationSnapRepository(db as never);

    const result = await repository.updateGraduationSnap({ posterImage: POSTER }, 0);

    expect(batch).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledTimes(1);
    expect(argsOf("values")[0]).toMatchObject({
      id: "default",
      title: DEFAULT_GRADUATION_SNAP.title,
      notices: JSON.stringify(DEFAULT_GRADUATION_SNAP.notices),
      posterImage: JSON.stringify(POSTER),
      version: 1,
    });
    expect(argsOf("onConflictDoNothing")).toHaveLength(1);
    expect(result).toMatchObject({
      status: "saved",
      changedFields: ["posterImage"],
    });
    expect(result.status === "saved" && result.previous.version).toBe(0);
    expect(result.status === "saved" && result.content.version).toBe(1);
  });

  it("저장된 버전과 같으면 전달된 항목만 갱신하고 version을 1 올린다", async () => {
    const portfolioImages = [
      { imageUrl: "https://cdn.example.com/1.jpg", width: 1448, height: 1920 },
    ];
    const { db, insert, argsOf } = createDb({
      batchResult: [
        [row({ version: 3 })],
        undefined,
        [
          row({
            posterImage: JSON.stringify(POSTER),
            portfolioImages: JSON.stringify(portfolioImages),
            version: 4,
          }),
        ],
      ],
    });
    const repository = createGraduationSnapRepository(db as never);

    const result = await repository.updateGraduationSnap(
      {
        title: DEFAULT_GRADUATION_SNAP.title,
        posterImage: POSTER,
        portfolioImages,
      },
      3,
    );

    expect(insert).not.toHaveBeenCalled();
    const set = argsOf("set")[0] as Record<string, unknown>;
    expect(Object.keys(set).sort()).toEqual(
      ["portfolioImages", "posterImage", "title", "updatedAt", "version"].sort(),
    );
    expect(set.version).toBe(4);
    if (result.status !== "saved") {
      throw new Error("저장되어야 한다");
    }
    expect(result.previous.posterImage).toBeNull();
    expect(result.content.posterImage).toEqual(POSTER);
    expect(result.content.version).toBe(4);
    expect(result.changedFields).toEqual(["posterImage", "portfolioImages"]);
  });

  it.each([
    ["다른 사람이 먼저 저장함", [row({ version: 4 })], 3],
    ["처음 저장하려는데 이미 행이 있음", [row({ version: 1 })], 0],
    ["행이 없는데 저장된 버전을 가정함", [], 2],
  ])("%s이면 충돌로 알린다", async (_label, beforeRows, expectedVersion) => {
    const { db } = createDb({
      batchResult: [beforeRows, undefined, beforeRows],
    });
    const repository = createGraduationSnapRepository(db as never);

    const result = await repository.updateGraduationSnap(
      { title: "새 제목" },
      expectedVersion,
    );

    expect(result).toEqual({ status: "conflict" });
  });

  it("기본 안내 본문은 sanitizer를 거쳐도 그대로다", () => {
    for (const notice of DEFAULT_GRADUATION_SNAP.notices) {
      expect(sanitizeRichTextHtml(notice.bodyHtml)).toBe(notice.bodyHtml);
    }
  });
});
