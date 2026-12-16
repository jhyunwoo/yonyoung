import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDbDataService } from "../../src/platform/db/data-service-composition";
import {
  IDs,
  createActor,
  createTestApp,
} from "../../src/tests/test-helpers";

const db = env.db as D1Database;

const KEYS = {
  posterX: "graduation-snap/user-1/image/1111-poster-x.png",
  posterY: "graduation-snap/user-1/image/2222-poster-y.png",
  portfolio1: "graduation-snap/user-1/image/3333-portfolio-1.jpg",
  portfolio2: "graduation-snap/user-1/image/4444-portfolio-2.jpg",
};

const signedUrl = (key: string) =>
  `https://yonyoung.example/api/public/media/${key}?sig=abc`;
const image = (key: string) => ({
  imageUrl: signedUrl(key),
  width: 1448,
  height: 1920,
});

type Content = {
  version: number;
  title: string;
  posterImage: { imageUrl: string } | null;
  portfolioImages: { imageUrl: string }[];
};

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
  await db.prepare("DELETE FROM graduation_snap_content").run();
});

describe("졸업스냅 동시 저장 (실제 D1)", () => {
  it("옛 폼으로 저장하면 409이고, 다른 관리자가 새로 올린 사진을 지우지 않는다", async () => {
    const dataService = createDbDataService(db);
    const deleteUnreferencedUploads = vi.fn(
      async (_c: unknown, _keys: readonly string[]) => undefined,
    );
    const createAdminApp = (role: "president" | "vice_president") =>
      createTestApp({
        actor: createActor(
          role,
          role === "president" ? IDs.president : IDs.vicePresident,
        ),
        dataService,
        overrides: { deleteUnreferencedUploads },
      });
    const adminA = createAdminApp("president");
    const adminB = createAdminApp("vice_president");
    const read = async (app: ReturnType<typeof createTestApp>) => {
      const response = await app.request("/api/graduation-snap");
      expect(response.status).toBe(200);
      return ((await response.json()) as { data: Content }).data;
    };
    const save = (
      app: ReturnType<typeof createTestApp>,
      body: Record<string, unknown>,
    ) =>
      app.request("/api/graduation-snap", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const cleanedKeys = () =>
      deleteUnreferencedUploads.mock.calls.flatMap(([, keys]) => [...keys]);

    // 저장 전에는 기본 내용(version 0)이고, 처음 저장하면 version 1이 된다.
    expect((await read(adminA)).version).toBe(0);
    const first = await save(adminA, {
      expectedVersion: 0,
      posterImage: image(KEYS.posterX),
      portfolioImages: [image(KEYS.portfolio1)],
    });
    expect(first.status).toBe(200);

    // A와 B가 같은 내용(포스터 X, version 1)으로 편집을 시작한다.
    const formA = await read(adminA);
    const formB = await read(adminB);
    expect(formA.version).toBe(1);
    expect(formB.posterImage?.imageUrl).toBe(signedUrl(KEYS.posterX));

    // A가 포스터를 Y로, 포트폴리오를 바꿔 저장한다 → X와 옛 포트폴리오 사진이 지워진다.
    const saveA = await save(adminA, {
      expectedVersion: formA.version,
      posterImage: image(KEYS.posterY),
      portfolioImages: [image(KEYS.portfolio2)],
    });
    expect(saveA.status).toBe(200);
    expect(cleanedKeys().sort()).toEqual(
      [KEYS.posterX, KEYS.portfolio1].sort(),
    );

    // B가 옛 폼(포스터 X)을 그대로 저장한다 → 거절되고 Y는 지워지지 않는다.
    const saveB = await save(adminB, {
      expectedVersion: formB.version,
      posterImage: image(KEYS.posterX),
      portfolioImages: [image(KEYS.portfolio1)],
    });
    expect(saveB.status).toBe(409);
    expect(
      ((await saveB.json()) as { error: { code: string } }).error.code,
    ).toBe("VERSION_CONFLICT");
    expect(cleanedKeys()).not.toContain(KEYS.posterY);
    expect(cleanedKeys()).not.toContain(KEYS.portfolio2);

    const afterConflict = await read(adminB);
    expect(afterConflict.version).toBe(2);
    expect(afterConflict.posterImage?.imageUrl).toBe(signedUrl(KEYS.posterY));
    expect(afterConflict.portfolioImages.map((item) => item.imageUrl)).toEqual(
      [signedUrl(KEYS.portfolio2)],
    );

    // 새로 읽은 B는 다시 저장할 수 있고 version이 1 오른다.
    const retryB = await save(adminB, {
      expectedVersion: afterConflict.version,
      title: "2027 졸업스냅 프로젝트",
    });
    expect(retryB.status).toBe(200);
    const final = ((await retryB.json()) as { data: Content }).data;
    expect(final.version).toBe(3);
    expect(final.title).toBe("2027 졸업스냅 프로젝트");
    expect(final.posterImage?.imageUrl).toBe(signedUrl(KEYS.posterY));

    // 감사 로그는 실제로 저장된 세 번만 남는다(충돌한 요청은 없음).
    const logs = await dataService.listAuditLogs(
      "graduation_snap",
      "default",
      20,
    );
    expect(logs).toHaveLength(3);
  });
});
