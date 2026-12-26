import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createDbDataService } from "../../src/app/data-service";

const db = env.db as D1Database;

const seed = (sql: string) => db.prepare(sql).run();
const countOf = async (table: string) =>
  (
    await db
      .prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE deleted_at IS NULL`)
      .first<{ n: number }>()
  )?.n;
const succeeded = async (writes: Promise<unknown>[]) =>
  (await Promise.allSettled(writes)).filter(
    (result) => result.status === "fulfilled",
  ).length;

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
  await seed("DELETE FROM linktree_items");
  await seed("DELETE FROM linktree");
});

describe("링크 모음 개수 상한 (실제 D1)", () => {
  it("동시에 만들어도 링크 모음은 100개, 링크는 모두 합쳐 500개를 넘지 않는다", async () => {
    const dataService = createDbDataService(db);

    await seed(`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 98)
      INSERT INTO linktree (id, name) SELECT 'group-' || i, 'g' FROM n
    `);
    // 지운 것은 세지 않는다.
    await seed(
      "INSERT INTO linktree (id, name, deleted_at) VALUES ('deleted', 'g', 1)",
    );
    expect(
      await succeeded(
        Array.from({ length: 5 }, () =>
          dataService.createLinktree({ name: "새 모음" }),
        ),
      ),
    ).toBe(2);
    expect(await countOf("linktree")).toBe(100);

    await seed(`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 498)
      INSERT INTO linktree_items (id, linktree_id, name, link)
      SELECT 'item-' || i, 'group-' || (i % 98 + 1), 'l', 'https://example.com' FROM n
    `);
    expect(
      await succeeded(
        Array.from({ length: 5 }, () =>
          dataService.addLinktreeItem("group-1", {
            name: "새 링크",
            link: "https://example.com",
          }),
        ),
      ),
    ).toBe(2);
    expect(await countOf("linktree_items")).toBe(500);
  });

  it("상한 아래에서는 넣은 값이 그대로 저장된다", async () => {
    await seed("DELETE FROM linktree_items");
    await seed("DELETE FROM linktree");
    const dataService = createDbDataService(db);
    const before = Date.now();

    const group = await dataService.createLinktree({ name: "공식 채널" });
    const item = await dataService.addLinktreeItem(group.id, {
      name: "인스타그램",
      link: "https://example.com/ig",
    });

    const stored = await dataService.getLinktreeById(group.id);
    expect(stored).toMatchObject({ name: "공식 채널", deletedAt: null });
    expect(stored?.items).toHaveLength(1);
    expect(stored?.items[0]).toMatchObject({
      id: item?.id,
      linktreeId: group.id,
      name: "인스타그램",
      link: "https://example.com/ig",
      deletedAt: null,
    });
    expect(stored?.items[0]?.createdAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(stored?.createdAt.getTime()).toBeGreaterThanOrEqual(before);
  });
});
