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
      deletedBy = "user-1",
    ) => {
      const bucket = createBucket(uploadedAt);
      return deleteUnreferencedObjects({
        database: createDatabase({}) as never,
        bucket: bucket as never,
        keys,
        holdCapacity: (objects) =>
          holdCapacityForDeletedUploads(store, objects, deletedBy),
      });
    };
    const reserveUpload = async (
      store: UploadReservationStore,
      id: string,
      fileSize = MIB_50,
    ) => {
      const now = Date.now();
      await store.reserve({
        id,
        actorId: "user-1",
        fileSize,
        observedUsedBytes: 0,
        observedAt: now,
        grantExpiresAt: now + 60 * 60 * 1000,
        expiresAt: now + 24 * 60 * 60 * 1000,
      });
    };
    const reservedBytes = async (store: UploadReservationStore) =>
      (await store.listActive("user-1", Date.now())).reduce(
        (total, reservation) => total + reservation.fileSize,
        0,
      );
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

    it("올린 사람이 스스로 지울 때는 한도에 들어가는 객체만 지우고 나머지는 사용량에 남긴다", async () => {
      const store = createMemoryUploadReservationStore();
      await uploadAndRemove(store, ownKeys(18, "first"), Date.now());

      // 1024MiB 가운데 900MiB가 잡혀 있어 50MiB는 두 개만 더 들어간다.
      const second = ownKeys(3, "second");
      expect(await uploadAndRemove(store, second, Date.now())).toEqual(
        second.slice(0, 2),
      );
    });

    // 올린 사람이 예약 슬롯과 용량을 채워 두는 것으로 남의 삭제를 막을 수 있으면 안 된다.
    it("올린 사람이 예약을 가득 채워 두어도 회장이 지우면 바로 지운다", async () => {
      const store = createMemoryUploadReservationStore();
      for (let index = 0; index < 10; index += 1) {
        await reserveUpload(store, `users/user-1/profile/pending-${index}`, 1);
      }
      const keys = ownKeys(1, "abusive");

      expect(await uploadAndRemove(store, keys, Date.now(), "user-1")).toEqual(
        [],
      );
      expect(
        await uploadAndRemove(store, keys, Date.now(), "president-1"),
      ).toEqual(keys);
    });

    it("다른 사람이 1GiB 넘게 지워도 모두 지우고, 들어가는 만큼만 예약으로 잡는다", async () => {
      const store = createMemoryUploadReservationStore();
      const keys = ownKeys(30, "activity");

      expect(
        await uploadAndRemove(store, keys, Date.now(), "manager-2"),
      ).toEqual(keys);
      expect(await reservedBytes(store)).toBe(20 * MIB_50);
    });

    it("예약 저장소가 실패해도 다른 사람의 삭제는 진행하고, 본인 삭제는 미룬다", async () => {
      const store = createMemoryUploadReservationStore();
      vi.spyOn(store, "listActive").mockRejectedValue(new Error("D1 down"));
      const keys = ownKeys(1, "outage");

      expect(
        await uploadAndRemove(store, keys, Date.now(), "president-1"),
      ).toEqual(keys);
      expect(await uploadAndRemove(store, keys, Date.now())).toEqual([]);
    });

    it("그 객체의 업로드 예약이 살아 있으면 새로 잡지 않고 이어 받아 두 번 세지 않는다", async () => {
      vi.useFakeTimers();
      try {
        const store = createMemoryUploadReservationStore();
        const size = 600 * 1024 * 1024;
        const id = "users/user-1/profile/aaaa";
        await reserveUpload(store, id, size);
        const uploadedAt = Date.now();
        await store.settle(id, uploadedAt + 2 * 60 * 1000);

        const bucket = createBucket(uploadedAt);
        bucket.head.mockImplementation(async (key: string) => ({
          key,
          size,
          uploaded: new Date(uploadedAt),
        }));
        expect(
          await deleteUnreferencedObjects({
            database: createDatabase({}) as never,
            bucket: bucket as never,
            keys: [`${id}-big.jpg`],
            holdCapacity: (objects) =>
              holdCapacityForDeletedUploads(store, objects, "user-1"),
          }),
        ).toEqual([`${id}-big.jpg`]);
        expect(await reservedBytes(store)).toBe(size);

        // 뒤늦은 정산이 이어 받은 예약을 줄이지 못한다.
        await store.settle(id, Date.now());
        vi.setSystemTime(uploadedAt + 60 * 60 * 1000);
        expect(await reservedBytes(store)).toBe(size);
        vi.setSystemTime(uploadedAt + 63 * 60 * 1000);
        expect(await reservedBytes(store)).toBe(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("R2가 한 객체의 조회에 실패해도 나머지는 정리한다", async () => {
      const store = createMemoryUploadReservationStore();
      const [broken, ...rest] = ownKeys(3, "flaky") as [string, ...string[]];
      const remove = (deletedBy: string) => {
        const bucket = createBucket(Date.now());
        bucket.head.mockImplementation(async (key: string) => {
          if (key === broken) {
            throw new Error("R2 internal error");
          }
          return { key, size: MIB_50, uploaded: new Date() };
        });
        return deleteUnreferencedObjects({
          database: createDatabase({}) as never,
          bucket: bucket as never,
          keys: [broken, ...rest],
          holdCapacity: (objects) =>
            holdCapacityForDeletedUploads(store, objects, deletedBy),
        });
      };

      // 크기를 모르면 예약을 잡지 못한 것으로 본다: 본인이면 남기고, 다른 사람이면 지운다.
      expect(await remove("user-1")).toEqual(rest);
      expect(await remove("president-1")).toEqual([broken, ...rest]);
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
