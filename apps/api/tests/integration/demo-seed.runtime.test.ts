import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildDemoSeed,
  CLEARED_TABLES,
} from "../../scripts/demo-seed/build.mjs";
import { parseManagedObjectKey } from "../../src/shared/storage/object-keys";
import { verifySignedPublicObjectSignature } from "../../src/shared/storage/public-object-signature";

const db = env.db as D1Database;
const SITE_ORIGIN = "https://demo.example.com";
const SIGNING_SECRET = "test-only-demo-signing-secret-0123456789";
const NOW = Date.parse("2026-12-22T15:00:00+09:00");

const input = {
  now: NOW,
  siteOrigin: SITE_ORIGIN,
  signingSecret: SIGNING_SECRET,
};
// 사진은 받지 않는다. 크기와 태그는 저장소의 photos.json 에 있다.
const seed = buildDemoSeed(input);

const applySeed = async () => {
  for (const statement of seed.statements) {
    await db.prepare(statement).run();
  }
};
const readAll = async <T>(sql: string) =>
  (await db.prepare(sql).all<T>()).results;

const countRows = async () => {
  const counts: Record<string, number> = {};
  for (const table of CLEARED_TABLES) {
    const row = await db
      .prepare(`SELECT COUNT(*) AS n FROM \`${table}\``)
      .first<{ n: number }>();
    if (row && row.n > 0) {
      counts[table] = row.n;
    }
  }
  return counts;
};

describe("데모 시드 (실제 D1)", () => {
  beforeAll(async () => {
    await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
    // 비우기가 막히거나 남길 수 있는 옛 데이터: 마지막 회장과 그 로그인 정보
    await db.batch([
      db.prepare(
        `INSERT INTO user (id, name, email, role)
         VALUES ('old-president', '옛 회장', 'old@example.org', 'president')`,
      ),
      db.prepare(
        `INSERT INTO session (id, expires_at, token, updated_at, user_id)
         VALUES ('old-session', 1, 'old-token', 1, 'old-president')`,
      ),
    ]);
    // 두 번 이어서 적용해도 같은 결과여야 한다.
    await applySeed();
    await applySeed();
  });

  it("모든 데이터 표를 비우고 새 데이터만 남긴다", async () => {
    const tables = await readAll<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'
         AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'
         AND name NOT IN ('d1_migrations', '__drizzle_migrations')`,
    );
    expect([...CLEARED_TABLES].sort()).toEqual(
      tables.map((table) => table.name).sort(),
    );
    expect(await countRows()).toEqual(seed.rowCounts);
    expect(await readAll("PRAGMA foreign_key_check")).toEqual([]);
  });

  it("같은 입력이면 같은 SQL 을 만들고 문장은 D1 한도보다 작다", () => {
    expect(buildDemoSeed(input).statements).toEqual(seed.statements);
    const encoder = new TextEncoder();
    const sizes = seed.statements.map((sql) => encoder.encode(sql).length);
    expect(Math.max(...sizes)).toBeLessThan(100_000);
  });

  it("이메일·전화·링크는 모두 가짜 값이다", async () => {
    const users = await readAll<{ email: string; phone_number: string | null }>(
      "SELECT email, phone_number FROM user",
    );
    expect(users.length).toBeGreaterThan(60);
    for (const user of users) {
      expect(user.email).toMatch(/^[a-z.]+@example\.com$/);
      if (user.phone_number !== null) {
        expect(user.phone_number).toMatch(/^010-0000-\d{4}$/);
      }
    }

    const sql = seed.statements.join("\n");
    const hosts = new Set(
      [...sql.matchAll(/https?:\/\/([^/"'\s<]+)/g)].map((match) => match[1]),
    );
    expect([...hosts].sort()).toEqual(["demo.example.com", "example.com"]);
    expect(
      // 앞뒤 글자를 함께 봐서 UUID·계좌번호의 일부를 전화번호로 읽지 않는다.
      [...sql.matchAll(/(?<![\w-])\d{2,3}-\d{3,4}-\d{4}(?![\w-])/g)]
        .map((match) => match[0])
        .filter((phone) => !phone.startsWith("010-0000-")),
    ).toEqual([]);
  });

  it("이미지 주소는 앱이 발급한 형식이고, 올릴 파일과 하나씩 짝이 맞는다", async () => {
    const userIds = new Set(
      (await readAll<{ id: string }>("SELECT id FROM user")).map(
        (user) => user.id,
      ),
    );
    const urls = [
      ...seed.statements
        .join("\n")
        .matchAll(/https:\/\/demo\.example\.com\/[^"'\s]+/g),
    ].map((match) => new URL(match[0]));
    expect(urls.length).toBe(seed.files.length);

    const keys = await Promise.all(
      urls.map(async (url) => {
        const objectKey = url.pathname.replace("/api/public/media/", "");
        expect(userIds).toContain(parseManagedObjectKey(objectKey)?.actorId);
        expect(
          await verifySignedPublicObjectSignature({
            objectKey,
            signature: url.searchParams.get("sig"),
            signingSecret: SIGNING_SECRET,
          }),
        ).toBe(true);
        return objectKey;
      }),
    );
    expect(keys.sort()).toEqual(seed.files.map((file) => file.key).sort());
  });

  it("조회수 합계가 방문 기록과 맞고, 기준 시각 뒤의 기록은 없다", async () => {
    const totals = await db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM analytics_events) AS events,
           (SELECT SUM(view_count) FROM page_views) AS views,
           (SELECT SUM(view_count) FROM view_counts) AS counts,
           (SELECT MAX(visited_at) FROM analytics_events) AS last_visit,
           (SELECT MAX(created_at) FROM audit_logs) AS last_audit`,
      )
      .first<Record<string, number>>();
    expect(totals?.views).toBe(totals?.events);
    expect(totals?.counts).toBe(totals?.events);
    expect(totals?.last_visit).toBeLessThan(NOW);
    expect(totals?.last_audit).toBeLessThan(NOW);
  });
});
