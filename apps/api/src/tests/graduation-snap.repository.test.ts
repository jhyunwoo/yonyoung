import { describe, expect, it, vi } from "vitest";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import { createGraduationSnapRepository } from "../features/graduation-snap/graduation-snap.repository";
import { sanitizeRichTextHtml } from "../lib/content/rich-text";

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
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
});

const createDb = (input: {
  findFirst?: Record<string, unknown> | undefined;
  batchResult?: unknown[];
}) => {
  const inserted: Record<string, unknown>[] = [];
  const conflictSets: Record<string, unknown>[] = [];
  const chain = () => {
    const query: Record<string, unknown> = {};
    for (const method of ["from", "where", "limit"]) {
      query[method] = () => query;
    }
    query.values = (values: Record<string, unknown>) => {
      inserted.push(values);
      return query;
    };
    query.onConflictDoUpdate = ({ set }: { set: Record<string, unknown> }) => {
      conflictSets.push(set);
      return query;
    };
    return query;
  };
  const batch = vi.fn(async () => input.batchResult ?? []);
  return {
    batch,
    inserted,
    conflictSets,
    db: {
      query: {
        graduationSnapContent: {
          findFirst: vi.fn(async () => input.findFirst),
        },
      },
      select: vi.fn(chain),
      insert: vi.fn(chain),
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

  it("전달된 항목만 갱신하고, 같은 batch의 직전·직후 값으로 실제로 바뀐 항목을 돌려준다", async () => {
    const portfolioImages = [
      { imageUrl: "https://cdn.example.com/1.jpg", width: 1448, height: 1920 },
    ];
    const { db, batch, inserted, conflictSets } = createDb({
      findFirst: undefined,
      batchResult: [
        [row()],
        undefined,
        [
          row({
            posterImage: JSON.stringify(POSTER),
            portfolioImages: JSON.stringify(portfolioImages),
          }),
        ],
      ],
    });
    const repository = createGraduationSnapRepository(db as never);

    const result = await repository.updateGraduationSnap({
      title: DEFAULT_GRADUATION_SNAP.title,
      posterImage: POSTER,
      portfolioImages,
    });

    expect(batch).toHaveBeenCalledTimes(1);
    // 행이 없을 때를 위해 기본값으로 채운 전체 행을 넣되, 충돌 시에는 전달된 항목만 바꾼다.
    expect(inserted[0]).toMatchObject({
      id: "default",
      title: DEFAULT_GRADUATION_SNAP.title,
      notices: JSON.stringify(DEFAULT_GRADUATION_SNAP.notices),
      posterImage: JSON.stringify(POSTER),
    });
    expect(Object.keys(conflictSets[0] ?? {}).sort()).toEqual(
      ["portfolioImages", "posterImage", "title", "updatedAt"].sort(),
    );
    expect(result.previous.posterImage).toBeNull();
    expect(result.content.posterImage).toEqual(POSTER);
    expect(result.content.portfolioImages).toEqual(portfolioImages);
    expect(result.changedFields).toEqual(["posterImage", "portfolioImages"]);
  });

  it("기본 안내 본문은 sanitizer를 거쳐도 그대로다", () => {
    for (const notice of DEFAULT_GRADUATION_SNAP.notices) {
      expect(sanitizeRichTextHtml(notice.bodyHtml)).toBe(notice.bodyHtml);
    }
  });
});
