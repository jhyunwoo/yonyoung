import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import type { Context } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { createDefaultDependencies } from "../../src/app/dependencies";
import { createD1UploadReservationStore } from "../../src/features/uploads/upload-reservation";
import type { HonoAppEnv } from "../../src/shared/env/bindings";

const db = env.db as D1Database;
const bucket = (env as unknown as { r2: R2Bucket }).r2;
const UPLOADER = "member-1";

const deleteAs = (actorId: string, keys: string[]) =>
  createDefaultDependencies().deleteUnreferencedUploads(
    {
      env,
      get: (name: string) => (name === "actor" ? { id: actorId } : undefined),
    } as unknown as Context<HonoAppEnv>,
    keys,
  );

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
});

describe("지운 파일의 R2 정리 (실제 D1·R2)", () => {
  it("올린 사람이 예약 10건을 열어 두어도 회장이 지운 사진은 바로 지운다", async () => {
    const key = `users/${UPLOADER}/profile/abusive-me.jpg`;
    await bucket.put(key, "photo");
    const store = createD1UploadReservationStore(db);
    const now = Date.now();
    for (let index = 0; index < 10; index += 1) {
      await store.reserve({
        id: `users/${UPLOADER}/profile/pending${index}`,
        actorId: UPLOADER,
        fileSize: 1,
        observedUsedBytes: 0,
        observedAt: now,
        grantExpiresAt: now + 60 * 60 * 1000,
        expiresAt: now + 24 * 60 * 60 * 1000,
      });
    }

    // 본인이 지울 때는 용량을 잡지 못해 남는다(한도 우회 방지).
    await deleteAs(UPLOADER, [key]);
    expect(await bucket.head(key)).not.toBeNull();

    await deleteAs("president-1", [key]);
    expect(await bucket.head(key)).toBeNull();
  });
});
