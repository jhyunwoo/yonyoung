import { describe, expect, it, vi } from "vitest";
import { extractManagedObjectKeys } from "../shared/storage/object-keys";
import {
  ORPHAN_SWEEP_MIN_OBJECT_AGE_MS,
  ORPHAN_SWEEP_STATE_KEY,
  runR2OrphanSweep,
} from "../platform/storage/orphan-sweep";

const NOW = Date.parse("2031-06-01T00:00:00.000Z");
const OLD = new Date(NOW - ORPHAN_SWEEP_MIN_OBJECT_AGE_MS - 1000);
const RECENT = new Date(NOW - 60 * 1000);

const KEYS = {
  liveCover: "activities/user-1/cover/aaaa-cover.jpg",
  liveDetail: "activities/user-1/detail/abab-detail.jpg",
  recentlyDeleted: "activities/user-1/detail/bbbb-detail.jpg",
  longDeleted: "activities/user-1/detail/cccc-detail.jpg",
  orphan: "exhibitions/user-2/detail/dddd-detail.jpg",
  freshUpload: "exhibitions/user-2/detail/eeee-detail.jpg",
  richText: "exhibitions/user-2/detail/ffff-inline.jpg",
  unmanaged: "legacy/some-file.jpg",
};

const signedUrl = (key: string) =>
  `https://yonyoung.example/api/public/media/${key
    .split("/")
    .map(encodeURIComponent)
    .join("/")}?sig=abc`;

const createDatabase = (tables: Record<string, Record<string, unknown>[]>, fail = false) => ({
  prepare: vi.fn((query: string) => ({
    all: async () => {
      if (fail) {
        throw new Error("D1_ERROR: no such table");
      }
      const table = Object.keys(tables).find((name) =>
        query.includes(`FROM ${name}`),
      );
      return { results: table ? tables[table] : [] };
    },
  })),
});

const createBucket = (objects: { key: string; uploaded: Date }[]) => {
  const stored = new Map<string, string>();
  return {
    stored,
    list: vi.fn(async ({ prefix }: { prefix?: string }) => ({
      objects: objects.filter((object) => object.key.startsWith(prefix ?? "")),
      truncated: false,
    })),
    delete: vi.fn(async () => undefined),
    get: vi.fn(async (key: string) => {
      const value = stored.get(key);
      return value === undefined ? null : { json: async () => JSON.parse(value) };
    }),
    put: vi.fn(async (key: string, value: string) => {
      stored.set(key, value);
    }),
  };
};

const fixture = () => {
  const database = createDatabase({
    activities: [{ a: signedUrl(KEYS.liveCover), b: "<p>본문</p>", deleted_at: null }],
    activity_images: [
      { a: signedUrl(KEYS.liveDetail), deleted_at: null },
      // soft delete된 행은 삭제 시점과 무관하게 참조로 보지 않는다.
      { a: signedUrl(KEYS.recentlyDeleted), deleted_at: NOW - 60_000 },
      { a: signedUrl(KEYS.longDeleted), deleted_at: NOW - 90 * 24 * 60 * 60 * 1000 },
    ],
    exhibitions: [
      { a: null, b: `<img src="${signedUrl(KEYS.richText)}">`, deleted_at: null },
    ],
  });
  const bucket = createBucket([
    { key: KEYS.liveCover, uploaded: OLD },
    { key: KEYS.liveDetail, uploaded: OLD },
    { key: KEYS.recentlyDeleted, uploaded: OLD },
    { key: KEYS.longDeleted, uploaded: OLD },
    { key: KEYS.orphan, uploaded: OLD },
    { key: KEYS.freshUpload, uploaded: RECENT },
    { key: KEYS.richText, uploaded: OLD },
    { key: KEYS.unmanaged, uploaded: OLD },
  ]);
  return { database, bucket };
};

describe("R2 orphan sweep", () => {
  it("URL 인코딩된 서명 URL과 리치텍스트에서도 객체 키를 찾는다", () => {
    expect(extractManagedObjectKeys(signedUrl(KEYS.liveCover))).toEqual([KEYS.liveCover]);
    expect(
      extractManagedObjectKeys(`<p><img src="${signedUrl(KEYS.richText)}"></p>`),
    ).toEqual([KEYS.richText]);
    expect(extractManagedObjectKeys(null)).toEqual([]);
  });

  it("dry-run은 고아만 찾아내고 아무것도 지우지 않는다", async () => {
    const { database, bucket } = fixture();

    const result = await runR2OrphanSweep({ database: database as never, bucket: bucket as never, enabled: false, now: NOW });

    expect(result).toMatchObject({ mode: "dry-run", orphanCount: 3, deletedCount: 0 });
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  it("활성화하면 오래된 고아와 soft delete된 행의 객체만 지운다", async () => {
    const { database, bucket } = fixture();

    const result = await runR2OrphanSweep({ database: database as never, bucket: bucket as never, enabled: true, now: NOW });

    expect(result.deletedCount).toBe(3);
    expect(bucket.delete).toHaveBeenCalledTimes(1);
    const deleted = (bucket.delete.mock.calls[0] as unknown as [string[]])[0];
    expect(new Set(deleted)).toEqual(
      new Set([KEYS.orphan, KEYS.recentlyDeleted, KEYS.longDeleted]),
    );
  });

  it("졸업스냅 포스터·대표 사진·포트폴리오·안내 본문의 업로드는 참조로 보고 남긴다", async () => {
    const GRADUATION_SNAP_KEYS = {
      poster: "graduation-snap/user-1/image/1111-poster.png",
      feature: "graduation-snap/user-1/image/2222-feature.jpg",
      portfolio: "graduation-snap/user-1/image/3333-portfolio.jpg",
      noticeLink: "graduation-snap/user-1/image/4444-notice.jpg",
      orphan: "graduation-snap/user-1/image/5555-removed.jpg",
    };
    const image = (key: string) =>
      JSON.stringify({ imageUrl: signedUrl(key), width: 1448, height: 1920 });
    const database = {
      prepare: vi.fn((query: string) => ({
        all: async () => {
          if (!query.includes("FROM graduation_snap_content")) {
            return { results: [] };
          }
          return {
            results: query.includes("notices AS a")
              ? [
                  {
                    a: JSON.stringify([
                      {
                        title: "안내",
                        bodyHtml: `<a href="${signedUrl(GRADUATION_SNAP_KEYS.noticeLink)}">여기</a>`,
                      },
                    ]),
                  },
                ]
              : [
                  {
                    a: image(GRADUATION_SNAP_KEYS.poster),
                    b: image(GRADUATION_SNAP_KEYS.feature),
                    c: `[${image(GRADUATION_SNAP_KEYS.portfolio)}]`,
                  },
                ],
          };
        },
      })),
    };
    const bucket = createBucket(
      Object.values(GRADUATION_SNAP_KEYS).map((key) => ({ key, uploaded: OLD })),
    );

    const result = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: true,
      now: NOW,
    });

    expect(result.deletedCount).toBe(1);
    expect(bucket.delete).toHaveBeenCalledWith([GRADUATION_SNAP_KEYS.orphan]);
  });

  it("한 번에 지우는 수를 제한한다", async () => {
    const { database, bucket } = fixture();

    const result = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: true,
      now: NOW,
      maxDeletes: 1,
    });

    expect(result.orphanCount).toBe(3);
    expect(result.deletedCount).toBe(1);
  });

  it("참조 조회가 실패하면 아무것도 지우지 않고 실패한다", async () => {
    const bucket = createBucket([{ key: KEYS.orphan, uploaded: OLD }]);

    await expect(
      runR2OrphanSweep({
        database: createDatabase({}, true) as never,
        bucket: bucket as never,
        enabled: true,
        now: NOW,
      }),
    ).rejects.toThrow();
    expect(bucket.delete).not.toHaveBeenCalled();
    expect(bucket.list).not.toHaveBeenCalled();
  });

  it("페이지 상한에 걸린 접두사는 다음 실행에서 커서부터 이어서 본다", async () => {
    // 한 페이지에 객체 1개씩 돌려주는 버킷: 상한(50페이지)보다 많은 60개
    const keys = Array.from(
      { length: 60 },
      (_, index) => `users/user-1/profile/${String(index).padStart(4, "0")}-p.jpg`,
    );
    const bucket = createBucket([]);
    bucket.list.mockImplementation(
      async ({ prefix, cursor }: { prefix?: string; cursor?: string }) => {
        if (prefix !== "users/") {
          return { objects: [], truncated: false };
        }
        const start = cursor ? Number(cursor) : 0;
        const key = keys[start];
        const next = start + 1;
        return {
          objects: key ? [{ key, uploaded: OLD }] : [],
          truncated: next < keys.length,
          ...(next < keys.length ? { cursor: String(next) } : {}),
        } as never;
      },
    );
    const database = createDatabase({});

    const first = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: false,
      now: NOW,
    });
    const second = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: false,
      now: NOW,
    });
    const third = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: false,
      now: NOW,
    });

    expect(first.scannedObjects).toBe(50);
    expect(second.scannedObjects).toBe(10);
    // 끝까지 본 뒤에는 커서를 지우고 처음부터 다시 본다.
    expect(third.scannedObjects).toBe(50);
    expect(JSON.parse(bucket.stored.get(ORPHAN_SWEEP_STATE_KEY) ?? "{}")).toEqual({
      cursors: { "users/": "50" },
    });
  });

  it("한도 때문에 못 지운 고아가 남은 접두사는 커서를 전진시키지 않는다", async () => {
    const keys = Array.from(
      { length: 60 },
      (_, index) => `users/user-1/profile/${String(index).padStart(4, "0")}-p.jpg`,
    );
    const bucket = createBucket([]);
    bucket.list.mockImplementation(
      async ({ prefix, cursor }: { prefix?: string; cursor?: string }) => {
        if (prefix !== "users/") {
          return { objects: [], truncated: false };
        }
        const start = cursor ? Number(cursor) : 0;
        const key = keys[start];
        const next = start + 1;
        return {
          objects: key ? [{ key, uploaded: OLD }] : [],
          truncated: next < keys.length,
          ...(next < keys.length ? { cursor: String(next) } : {}),
        } as never;
      },
    );
    const database = createDatabase({});

    const first = await runR2OrphanSweep({
      database: database as never,
      bucket: bucket as never,
      enabled: true,
      now: NOW,
      maxDeletes: 10,
    });

    // 50개를 봤지만 10개만 지웠으므로 다음 실행도 같은 구간(처음)부터 다시 본다.
    expect(first).toMatchObject({ scannedObjects: 50, orphanCount: 50, deletedCount: 10 });
    expect(JSON.parse(bucket.stored.get(ORPHAN_SWEEP_STATE_KEY) ?? "{}")).toEqual({
      cursors: {},
    });
  });
});
