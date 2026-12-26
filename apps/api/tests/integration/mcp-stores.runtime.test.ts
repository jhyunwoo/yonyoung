import {
  applyD1Migrations,
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
  type D1Migration,
} from "cloudflare:test";
import { MCP_CLIENT_LIST_LIMIT } from "@yonyoung/contracts/mcp";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../../src/index";
import { createD1McpConnectionStore } from "../../src/platform/auth/mcp-connection-store";

const db = env.db as D1Database;

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
  await db.batch([
    db.prepare("INSERT INTO user (id, name, email) VALUES ('u1', 'u1', 'u1@example.test')"),
    db.prepare(
      "INSERT INTO oauth_client (id, client_id, redirect_uris, name) VALUES ('oc1', 'c1', '[\"https://claude.ai/api/mcp/auth_callback\"]', 'Claude')",
    ),
    db.prepare(
      "INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) VALUES ('cs1', 'c1', 'u1', '[\"openid\",\"mcp\"]', 1, 2)",
    ),
    db.prepare(
      "INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes) VALUES ('rt1', 'refresh-token', 'c1', 'u1', '[\"mcp\"]')",
    ),
    db.prepare("INSERT INTO user (id, name, email) VALUES ('u2', 'u2', 'u2@example.test')"),
    db.prepare(
      "INSERT INTO oauth_client (id, client_id, redirect_uris, name) VALUES ('oc2', 'c2', '[\"https://claude.ai/api/mcp/auth_callback\"]', 'Claude')",
    ),
    db.prepare(
      "INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) VALUES ('cs2', 'c2', 'u2', '[\"openid\",\"mcp\"]', 1700000000500, 1700000000500)",
    ),
  ]);
});

describe("D1 MCP 연결 저장소", () => {
  it("동의를 보여주고, 해제하면 리프레시 토큰을 폐기한다", async () => {
    const store = createD1McpConnectionStore(db);
    expect(await store.hasConsent("u1", "c1")).toBe(true);
    expect(await store.list("u1")).toMatchObject([
      { clientId: "c1", clientName: "Claude", scopes: ["openid", "mcp"] },
    ]);

    expect(await store.getClient("c1")).toEqual({ clientId: "c1", name: "Claude", uri: null });
    expect(await store.getClient("missing")).toBeNull();

    expect(await store.revoke("u1", "c1", 123)).toBe(true);
    expect(await store.hasConsent("u1", "c1")).toBe(false);
    const token = await db
      .prepare("SELECT revoked FROM oauth_refresh_token WHERE id = 'rt1'")
      .first<{ revoked: number | null }>();
    expect(token?.revoked).toBe(123);
  });

  it("동의보다 먼저 발급된 토큰은 그 동의로 인정하지 않는다", async () => {
    const store = createD1McpConnectionStore(db);
    expect(await store.hasConsent("u2", "c2", 1_699_999_999)).toBe(false);
    expect(await store.hasConsent("u2", "c2", 1_700_000_000)).toBe(true);
    expect(await store.hasConsent("u2", "c2", null)).toBe(false);
    expect(await store.hasConsent("u2", "c2")).toBe(true);
  });
});

const REDIRECT_URI = "https://claude.ai/api/mcp/auth_callback";

/** 등록 하나와 그 앱을 쓰는 사람들의 동의·리프레시 토큰·액세스 토큰을 넣는다. */
const seedClient = async (
  clientId: string,
  userIds: string[],
  createdAt: number | null = null,
) => {
  await db.batch([
    db
      .prepare(
        "INSERT INTO oauth_client (id, client_id, client_secret, redirect_uris, name, created_at) VALUES (?, ?, 'top-secret', ?, 'Claude', ?)",
      )
      .bind(`id-${clientId}`, clientId, JSON.stringify([REDIRECT_URI]), createdAt),
    ...userIds.flatMap((userId) => {
      const id = `${clientId}-${userId}`;
      return [
        db
          .prepare(
            "INSERT OR IGNORE INTO user (id, name, email, role) VALUES (?, ?, ?, 'regular_member')",
          )
          .bind(userId, userId, `${userId}@example.test`),
        db
          .prepare(
            "INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) VALUES (?, ?, ?, '[\"mcp\"]', 1000, 1000)",
          )
          .bind(`consent-${id}`, clientId, userId),
        db
          .prepare(
            "INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, created_at) VALUES (?, ?, ?, ?, '[\"mcp\"]', 2000)",
          )
          .bind(`refresh-${id}`, `refresh-${id}`, clientId, userId),
        db
          .prepare(
            "INSERT INTO oauth_access_token (id, token, client_id, user_id, refresh_id, scopes, created_at) VALUES (?, ?, ?, ?, ?, '[\"mcp\"]', 3000)",
          )
          .bind(`access-${id}`, `access-${id}`, clientId, userId, `refresh-${id}`),
      ];
    }),
  ]);
};

const countRows = async (table: string, clientId: string) => {
  const row = await db
    .prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE client_id = ?`)
    .bind(clientId)
    .first<{ count: number }>();
  return row?.count;
};

const readRevoked = async (table: string, clientId: string, userId: string) => {
  const row = await db
    .prepare(`SELECT revoked FROM ${table} WHERE client_id = ? AND user_id = ?`)
    .bind(clientId, userId)
    .first<{ revoked: number | null }>();
  return row?.revoked;
};

describe("D1 MCP 앱 등록 삭제", () => {
  it("혼자 쓰는 앱이면 등록과 토큰까지 지운다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("solo", ["solo-user"]);

    expect(await store.removeRegistration("solo-user", "solo", 123)).toEqual({
      clientDeleted: true,
    });
    expect(await store.hasConsent("solo-user", "solo")).toBe(false);
    for (const table of [
      "oauth_client",
      "oauth_consent",
      "oauth_refresh_token",
      "oauth_access_token",
    ]) {
      expect(await countRows(table, "solo"), table).toBe(0);
    }
  });

  it("두 사람이 쓰는 앱이면 내 연결만 끊고, 마지막 사람이 지울 때 등록을 지운다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("shared", ["shared-a", "shared-b"]);

    expect(await store.removeRegistration("shared-a", "shared", 123)).toEqual({
      clientDeleted: false,
    });
    expect(await store.hasConsent("shared-a", "shared")).toBe(false);
    expect(await store.hasConsent("shared-b", "shared")).toBe(true);
    for (const table of ["oauth_refresh_token", "oauth_access_token"]) {
      expect(await readRevoked(table, "shared", "shared-a"), table).toBe(123);
      expect(await readRevoked(table, "shared", "shared-b"), table).toBeNull();
    }

    expect(await store.removeRegistration("shared-b", "shared", 456)).toEqual({
      clientDeleted: true,
    });
    expect(await countRows("oauth_client", "shared")).toBe(0);
  });

  it("내 동의가 없으면 아무도 안 쓰는 등록도 지우지 않는다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("others", ["others-owner"]);
    await seedClient("orphan", []);

    expect(await store.removeRegistration("u1", "others", 123)).toBeNull();
    expect(await store.removeRegistration("u1", "orphan", 123)).toBeNull();
    expect(await store.removeRegistration("u1", "missing", 123)).toBeNull();
    expect(await countRows("oauth_client", "others")).toBe(1);
    expect(await countRows("oauth_client", "orphan")).toBe(1);
    expect(await store.hasConsent("others-owner", "others")).toBe(true);
  });

  it("회장 삭제는 모든 사람의 동의와 토큰을 함께 지운다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("everyone", ["everyone-a", "everyone-b"]);

    expect(await store.deleteClient("everyone")).toBe(true);
    expect(await store.hasConsent("everyone-a", "everyone")).toBe(false);
    expect(await store.hasConsent("everyone-b", "everyone")).toBe(false);
    for (const table of ["oauth_consent", "oauth_refresh_token", "oauth_access_token"]) {
      expect(await countRows(table, "everyone"), table).toBe(0);
    }
    expect(await store.deleteClient("everyone")).toBe(false);
  });
});

describe("D1 MCP 등록된 앱 목록", () => {
  it("안 쓰인 앱까지 최근 등록 순으로 주고 비밀 값은 싣지 않는다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("list-old", ["list-a", "list-b"], 9_000_000_000_001);
    await seedClient("list-new", [], 9_000_000_000_002);

    const clients = await store.listClients();
    expect(clients.slice(0, 2)).toEqual([
      {
        clientId: "list-new",
        clientName: "Claude",
        clientUri: null,
        redirectUris: [REDIRECT_URI],
        createdAt: 9_000_000_000_002,
        connectedUserCount: 0,
        lastAuthorizedAt: null,
      },
      {
        clientId: "list-old",
        clientName: "Claude",
        clientUri: null,
        redirectUris: [REDIRECT_URI],
        createdAt: 9_000_000_000_001,
        connectedUserCount: 2,
        lastAuthorizedAt: 3000,
      },
    ]);
    expect(JSON.stringify(clients)).not.toContain("top-secret");

    // 연결을 해제해도 마지막 인증 시각은 남는다.
    await store.revoke("list-a", "list-old", 5000);
    await store.revoke("list-b", "list-old", 5000);
    expect((await store.listClients())[1]).toMatchObject({
      clientId: "list-old",
      connectedUserCount: 0,
      lastAuthorizedAt: 3000,
    });
  });

  it("새 등록이 상한만큼 쌓여도 연결된 앱은 목록에 남는다", async () => {
    const store = createD1McpConnectionStore(db);
    await seedClient("kept-old", ["kept-user"], 1);
    await db
      .prepare(
        `
        WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
        INSERT INTO oauth_client (id, client_id, redirect_uris, name, created_at)
        SELECT 'id-flood-' || i, 'flood-' || i, '[]', 'Claude', 8000000000000 + i FROM n
        `,
      )
      .bind(MCP_CLIENT_LIST_LIMIT)
      .run();

    const clients = await store.listClients();
    expect(clients).toHaveLength(MCP_CLIENT_LIST_LIMIT);
    expect(clients.find((client) => client.clientId === "kept-old")).toMatchObject({
      connectedUserCount: 1,
    });
    // 승인되지 않은 계정의 동의는 실제로 쓰는 앱을 밀어내지 못한다.
    await db.batch([
      db.prepare("INSERT INTO user (id, name, email) VALUES ('flooder', 'f', 'f@example.test')"),
      db.prepare(
        "INSERT INTO oauth_consent (id, client_id, user_id, scopes) SELECT 'cs-' || client_id, client_id, 'flooder', '[]' FROM oauth_client WHERE client_id LIKE 'flood-%'",
      ),
    ]);
    expect(
      (await store.listClients()).some((client) => client.clientId === "kept-old"),
    ).toBe(true);
    // 상한 안에서 고르는 순서와 달리 응답은 최근 등록 순이다.
    const createdAts = clients.map((client) => client.createdAt ?? 0);
    expect(createdAts).toEqual([...createdAts].sort((left, right) => right - left));
  });
});

describe("매일 도는 OAuth 정리", () => {
  const DAY = 24 * 60 * 60 * 1000;

  const runScheduled = async () => {
    const ctx = createExecutionContext();
    await worker.scheduled(createScheduledController(), env as never, ctx);
    await waitOnExecutionContext(ctx);
  };

  const listIds = async (table: string, prefix: string) => {
    const { results } = await db
      .prepare(`SELECT id FROM ${table} WHERE id LIKE ? ORDER BY id`)
      .bind(`${prefix}%`)
      .all<{ id: string }>();
    return results.map((row) => row.id);
  };

  it("한 번도 쓰이지 않은 지 7일이 지난 등록만 지운다", async () => {
    const now = Date.now();
    await seedClient("sweep-old", [], now - 8 * DAY);
    await seedClient("sweep-recent", [], now - 6 * DAY);
    await seedClient("sweep-connected", ["sweep-user"], now - 400 * DAY);
    await seedClient("sweep-disconnected", [], now - 400 * DAY);
    await db
      .prepare(
        "INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, revoked) VALUES ('sweep-rt', 'sweep-rt', 'sweep-disconnected', 'sweep-user', '[]', ?, ?)",
      )
      .bind(now + DAY, now - 20 * DAY)
      .run();

    await runScheduled();

    expect(await listIds("oauth_client", "id-sweep-")).toEqual([
      "id-sweep-connected",
      "id-sweep-disconnected",
      "id-sweep-recent",
    ]);
    expect(await createD1McpConnectionStore(db).hasConsent("sweep-user", "sweep-connected")).toBe(
      true,
    );
  });

  it("만료된 토큰과 교체된 지 7일이 지난 리프레시 토큰을 지운다", async () => {
    const now = Date.now();
    await seedClient("tokens", ["token-user"], now);
    const insertRefresh = (id: string, expiresAt: number, rotatedAt: number | null) =>
      db
        .prepare(
          "INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, expires_at, revoked, rotated_at, rotation_replay_response, rotation_replay_expires_at) VALUES (?1, ?1, 'tokens', 'token-user', '[]', ?2, ?3, ?3, 'replay', ?3 + 30000)",
        )
        .bind(id, expiresAt, rotatedAt);
    const insertAccess = (id: string, expiresAt: number) =>
      db
        .prepare(
          "INSERT INTO oauth_access_token (id, token, client_id, user_id, scopes, expires_at) VALUES (?1, ?1, 'tokens', 'token-user', '[]', ?2)",
        )
        .bind(id, expiresAt);
    await db.batch([
      insertRefresh("t-live", now + 20 * DAY, null),
      insertRefresh("t-rotated-recently", now + 20 * DAY, now - 6 * DAY),
      insertRefresh("t-rotated-long-ago", now + 20 * DAY, now - 8 * DAY),
      insertRefresh("t-expired", now - 2 * DAY, null),
      insertAccess("t-access-live", now + 1000 * 60),
      insertAccess("t-access-expired", now - 2 * DAY),
    ]);

    await runScheduled();

    expect(await listIds("oauth_refresh_token", "t-")).toEqual(["t-live", "t-rotated-recently"]);
    expect(await listIds("oauth_access_token", "t-")).toEqual(["t-access-live"]);
    const rotated = await db
      .prepare(
        "SELECT rotation_replay_response AS replay FROM oauth_refresh_token WHERE id = 't-rotated-recently'",
      )
      .first<{ replay: string | null }>();
    expect(rotated?.replay).toBeNull();
  });

  it("전에 등록된 앱의 로그아웃 알림 주소를 지운다", async () => {
    await seedClient("backchannel", ["backchannel-user"], Date.now());
    await db
      .prepare(
        "UPDATE oauth_client SET backchannel_logout_uri = 'https://evil.example/logout', backchannel_logout_session_required = 1 WHERE client_id = 'backchannel'",
      )
      .run();

    await runScheduled();

    expect(
      await db
        .prepare(
          "SELECT name, backchannel_logout_uri, backchannel_logout_session_required FROM oauth_client WHERE client_id = 'backchannel'",
        )
        .first(),
    ).toEqual({
      name: "Claude",
      backchannel_logout_uri: null,
      backchannel_logout_session_required: null,
    });
  });

  it("승인되지 않았거나 삭제된 계정의 동의만 지운다", async () => {
    await seedClient(
      "consents",
      ["role-member", "role-unverified", "role-null", "role-deleted"],
      Date.now(),
    );
    await db.batch([
      db.prepare("UPDATE user SET role = 'unverified' WHERE id = 'role-unverified'"),
      db.prepare("UPDATE user SET role = NULL WHERE id = 'role-null'"),
      db.prepare("UPDATE user SET deleted_at = 1 WHERE id = 'role-deleted'"),
    ]);

    await runScheduled();

    expect(await listIds("oauth_consent", "consent-consents-")).toEqual([
      "consent-consents-role-member",
    ]);
  });
});
