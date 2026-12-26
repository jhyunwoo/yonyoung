import { describe, expect, it, vi } from "vitest";
import { collectRemovedObjectKeys } from "../shared/storage/object-keys";
import { deleteUnreferencedObjects } from "../platform/storage/removed-upload-cleanup";
import { holdCapacityForDeletedUploads } from "../features/uploads/upload-capacity.service";
import {
  UploadReservationLimitError,
  type UploadReservationStore,
} from "../features/uploads/upload.model";
import { createMemoryUploadReservationStore } from "../features/uploads/upload-reservation";

const MIB_50 = 50 * 1024 * 1024;

const KEYS = {
  removed: "activities/user-1/detail/aaaa-removed.jpg",
  stillUsed: "activities/user-1/cover/bbbb-shared.jpg",
  inRichText: "exhibitions/user-2/detail/cccc-inline.jpg",
  softDeletedOnly: "users/user-3/profile/dddd-old.jpg",
  kept: "users/user-3/profile/eeee-kept.jpg",
};

const signedUrl = (key: string) =>
  `https://yonyoung.example/api/public/media/${key
    .split("/")
    .map(encodeURIComponent)
    .join("/")}?sig=abc`;

const createDatabase = (
  tables: Record<string, Record<string, unknown>[]>,
  fail = false,
) => ({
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

const createBucket = (uploadedAt = 0) => ({
  head: vi.fn(async (key: string) => ({
    key,
    size: MIB_50,
    uploaded: new Date(uploadedAt),
  })),
  delete: vi.fn(async (_keys: string[]) => undefined),
});

const allowAll = async (objects: { key: string }[]) =>
  objects.map((object) => object.key);

describe("collectRemovedObjectKeys", () => {
  it("이전 값에만 있는 관리 객체 키를 돌려준다", () => {
    expect(
      collectRemovedObjectKeys(
        [
          signedUrl(KEYS.removed),
          [signedUrl(KEYS.kept), signedUrl(KEYS.softDeletedOnly)],
          `<p><img src="${signedUrl(KEYS.inRichText)}"></p>`,
          null,
          "https://example.com/external.png",
        ],
        [signedUrl(KEYS.kept), `<img src="${signedUrl(KEYS.inRichText)}">`],
      ).sort(),
    ).toEqual([KEYS.removed, KEYS.softDeletedOnly].sort());
  });

  it("바뀐 것이 없으면 빈 목록이다", () => {
    expect(
      collectRemovedObjectKeys([signedUrl(KEYS.kept)], [signedUrl(KEYS.kept)]),
    ).toEqual([]);
  });
});

describe("deleteUnreferencedObjects", () => {
  it("살아 있는 행이 더는 가리키지 않는 객체만 지운다", async () => {
    const database = createDatabase({
      activities: [
        { a: signedUrl(KEYS.stillUsed), b: "<p>본문</p>", deleted_at: null },
      ],
      exhibitions: [
        {
          a: null,
          b: `<img src="${signedUrl(KEYS.inRichText)}">`,
          deleted_at: null,
        },
      ],
      // soft delete된 행은 참조로 보지 않는다.
      '"user"': [{ a: signedUrl(KEYS.softDeletedOnly), deleted_at: 1 }],
    });
    const bucket = createBucket();

    const deleted = await deleteUnreferencedObjects({
      database: database as never,
      bucket: bucket as never,
      holdCapacity: allowAll,
      keys: [
        KEYS.removed,
        KEYS.stillUsed,
        KEYS.inRichText,
        KEYS.softDeletedOnly,
      ],
    });

    expect(deleted.sort()).toEqual([KEYS.removed, KEYS.softDeletedOnly].sort());
    expect(bucket.delete).toHaveBeenCalledTimes(1);
    expect(
      [...(bucket.delete.mock.calls[0] as unknown as [string[]])[0]].sort(),
    ).toEqual([KEYS.removed, KEYS.softDeletedOnly].sort());
  });

  it("관리 형식이 아닌 키는 건드리지 않는다", async () => {
    const bucket = createBucket();

    const deleted = await deleteUnreferencedObjects({
      database: createDatabase({}) as never,
      bucket: bucket as never,
      holdCapacity: allowAll,
      keys: ["legacy/some-file.jpg", "_system/state.json", "../etc/passwd"],
    });

    expect(deleted).toEqual([]);
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  it("참조 조회가 실패하면 아무것도 지우지 않고 실패한다", async () => {
    const bucket = createBucket();

    await expect(
      deleteUnreferencedObjects({
        database: createDatabase({}, true) as never,
        bucket: bucket as never,
        holdCapacity: allowAll,
        keys: [KEYS.removed],
      }),
    ).rejects.toThrow();
    expect(bucket.delete).not.toHaveBeenCalled();
  });

  // presigned URL은 한 시간 동안 다시 쓸 수 있다. 지운 용량을 바로 돌려주면 올리고-지우기를 되풀이해
  // URL을 쌓아 둔 뒤 한꺼번에 다시 올려 회원별 한도와 버킷 한도를 넘길 수 있다.
  describe("업로드 URL이 아직 살아 있는 객체", () => {
    const uploadAndRemove = (
      store: UploadReservationStore,
      keys: string[],
      uploadedAt: number,
    ) => {
      const bucket = createBucket(uploadedAt);
      return deleteUnreferencedObjects({
        database: createDatabase({}) as never,
        bucket: bucket as never,
        keys,
        holdCapacity: (objects) =>
          holdCapacityForDeletedUploads(store, objects),
      });
    };
    const ownKeys = (count: number, name: string) =>
      Array.from(
        { length: count },
        (_, index) => `users/user-1/profile/${name}-${index}.jpg`,
      );

    it("지운 용량을 URL이 만료될 때까지 그 회원의 예약으로 잡는다", async () => {
      vi.useFakeTimers();
      try {
        const store = createMemoryUploadReservationStore();
        const keys = ownKeys(20, "first");
        const uploadedAt = Date.now() - 60_000;

        expect(await uploadAndRemove(store, keys, uploadedAt)).toEqual(keys);

        // 1000MiB가 잡혀 있어 50MiB를 더 예약할 수 없다. 다른 회원은 막지 않는다.
        await expect(
          store.assertActorCapacity("user-1", MIB_50, Date.now()),
        ).rejects.toBeInstanceOf(UploadReservationLimitError);
        await store.assertActorCapacity("user-2", MIB_50, Date.now());

        vi.setSystemTime(uploadedAt + 60 * 60 * 1000);
        await expect(
          store.assertActorCapacity("user-1", MIB_50, Date.now()),
        ).rejects.toBeInstanceOf(UploadReservationLimitError);

        vi.setSystemTime(uploadedAt + 63 * 60 * 1000);
        await store.assertActorCapacity("user-1", MIB_50, Date.now());
      } finally {
        vi.useRealTimers();
      }
    });

    it("회원별 한도 안에서 잡을 수 없으면 지우지 않아 사용량에 남긴다", async () => {
      const store = createMemoryUploadReservationStore();
      await uploadAndRemove(store, ownKeys(20, "first"), Date.now());

      expect(
        await uploadAndRemove(store, ownKeys(1, "second"), Date.now()),
      ).toEqual([]);
    });

    it("동시 예약 슬롯은 차지하지 않는다", async () => {
      const store = createMemoryUploadReservationStore();
      for (const key of ownKeys(12, "one-by-one")) {
        expect(await uploadAndRemove(store, [key], Date.now())).toEqual([key]);
      }
      await store.assertActorCapacity("user-1", MIB_50, Date.now() + 1);
    });

    it("URL이 만료된 객체는 예약 없이 지운다", async () => {
      const store = createMemoryUploadReservationStore();
      const reserve = vi.spyOn(store, "reserve");
      const keys = ownKeys(30, "old");

      expect(
        await uploadAndRemove(store, keys, Date.now() - 63 * 60 * 1000),
      ).toEqual(keys);
      expect(reserve).not.toHaveBeenCalled();
    });
  });
});
