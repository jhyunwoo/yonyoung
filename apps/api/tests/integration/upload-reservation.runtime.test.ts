import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  holdCapacityForDeletedUploads,
  reserveStorageCapacityForUpload,
} from "../../src/features/uploads/upload-capacity.service";
import { createD1UploadReservationStore } from "../../src/features/uploads/upload-reservation";

const db = env.db as D1Database;
const GRACE_MS = 2 * 60 * 1000;

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
});

describe("D1 업로드 예약 저장소", () => {
  it("슬롯만 반납하고 용량은 URL 만료까지 잡아 두며, 다시 불러도 줄어들지 않는다", async () => {
    const store = createD1UploadReservationStore(db);
    const now = Date.now();
    const grantExpiresAt = now + 60 * 60 * 1000;
    await store.reserve({
      id: "activities/actor-1/detail/8f14e45f-ceea-467a-9575-9b5a4a4c1234",
      actorId: "actor-1",
      fileSize: 1024,
      observedUsedBytes: 0,
      observedAt: now,
      grantExpiresAt,
      expiresAt: now + 24 * 60 * 60 * 1000,
    });
    const id = "activities/actor-1/detail/8f14e45f-ceea-467a-9575-9b5a4a4c1234";

    const releasedAt = Date.now();
    await store.holdUntilGrantExpiry(id, releasedAt, GRACE_MS);
    const held = await store.get(id);
    expect(held?.grantExpiresAt).toBe(releasedAt);
    expect(held?.expiresAt).toBe(grantExpiresAt + GRACE_MS);

    await store.holdUntilGrantExpiry(id, releasedAt + 1_000, GRACE_MS);
    expect(await store.get(id)).toEqual(held);
  });

  it("방금 올린 객체를 지우면 D1 트리거를 통과해 용량을 URL 만료까지 다시 잡는다", async () => {
    const store = createD1UploadReservationStore(db);
    const actorId = "actor-2";
    const mib = 1024 * 1024;
    const object = (index: number, size: number) => ({
      key: `users/${actorId}/profile/${index}-me.jpg`,
      size,
      uploadedAt: Date.now(),
    });

    // 하나씩 지워도 동시 예약 슬롯(10개)에 걸리지 않는다.
    for (let index = 0; index < 11; index += 1) {
      expect(
        await holdCapacityForDeletedUploads(store, [object(index, mib)], actorId),
      ).toHaveLength(1);
    }
    expect(
      await holdCapacityForDeletedUploads(store, [object(11, 1013 * mib)], actorId),
    ).toHaveLength(1);
    // 1GiB를 넘기면 본인은 지울 수 없고, 다른 사람은 예약 없이 지운다.
    expect(
      await holdCapacityForDeletedUploads(store, [object(12, mib)], actorId),
    ).toEqual([]);
    expect(
      await holdCapacityForDeletedUploads(store, [object(12, mib)], "president"),
    ).toHaveLength(1);

    await expect(
      reserveStorageCapacityForUpload(
        {
          reservations: () => store,
          readTotalUsageBytes: async () => ({
            totalUsageBytes: 0,
            complete: true,
            observedAt: Date.now(),
          }),
        },
        { actorId, fileSize: mib, grantTtlMs: 60_000, capacityTtlMs: 120_000 },
      ),
    ).rejects.toThrow(/지운 파일.*(오전|오후) \d{1,2}:\d{2} 이후/);

    const held = await db
      .prepare(
        "SELECT MIN(expires_at) AS expires_at, SUM(file_size) AS bytes FROM upload_reservations WHERE actor_id = ?",
      )
      .bind(actorId)
      .first<{ expires_at: number; bytes: number }>();
    expect(held?.bytes).toBe(1024 * mib);
    expect(held?.expires_at).toBeGreaterThan(Date.now() + 59 * 60 * 1000);
  });

  it("업로드 예약이 살아 있는 객체를 지우면 그 예약을 이어 받아 두 번 세지 않는다", async () => {
    const store = createD1UploadReservationStore(db);
    const actorId = "actor-3";
    const now = Date.now();
    const fileSize = 600 * 1024 * 1024;
    const id = `activities/${actorId}/detail/8f14e45f-ceea-467a-9575-9b5a4a4c5678`;
    await store.reserve({
      id,
      actorId,
      fileSize,
      observedUsedBytes: 0,
      observedAt: now,
      grantExpiresAt: now + 60 * 60 * 1000,
      expiresAt: now + 24 * 60 * 60 * 1000,
    });

    const key = `${id}-big.jpg`;
    expect(
      await holdCapacityForDeletedUploads(
        store,
        [{ key, size: fileSize, uploadedAt: now }],
        actorId,
      ),
    ).toEqual([key]);

    expect(await store.get(id)).toBeNull();
    const active = await store.listActive(actorId, Date.now());
    expect(active).toHaveLength(1);
    expect(active[0]).toMatchObject({
      fileSize,
      expiresAt: now + 62 * 60 * 1000,
    });
    // 슬롯도 반납한다.
    expect(active[0]?.grantExpiresAt).toBeLessThanOrEqual(Date.now());
  });
});
