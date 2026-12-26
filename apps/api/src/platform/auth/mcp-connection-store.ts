import { MCP_CLIENT_LIST_LIMIT } from "@yonyoung/contracts/mcp";

export type McpConnection = {
  clientId: string;
  clientName: string | null;
  clientUri: string | null;
  scopes: string[];
  connectedAt: number;
  updatedAt: number;
};

/** 등록된 앱 하나. client_secret 같은 비밀 값은 읽지 않는다. */
export type McpClientRegistration = {
  clientId: string;
  clientName: string | null;
  clientUri: string | null;
  redirectUris: string[];
  createdAt: number | null;
  connectedUserCount: number;
  lastAuthorizedAt: number | null;
};

/**
 * 액세스 토큰은 서명만으로 검증되는 JWT라 연결 해제로 지워지지 않는다. 해제 후 같은
 * 클라이언트를 다시 연결하면 동의 행이 새로 생겨, 해제 전에 발급된 토큰이 만료 전까지
 * 되살아난다. 동의보다 먼저 발급된 토큰은 그 동의의 것이 아니다.
 * iat는 초 단위로 버려지므로 동의와 같은 초에 발급된 토큰은 받아들인다.
 */
export const isTokenIssuedUnderConsent = (
  tokenIssuedAtSeconds: number | null,
  consentCreatedAtMs: number | null,
): boolean => {
  if (consentCreatedAtMs === null) {
    return true;
  }
  if (tokenIssuedAtSeconds === null) {
    return false;
  }
  return tokenIssuedAtSeconds >= Math.floor(consentCreatedAtMs / 1000);
};

export interface McpConnectionStore {
  /**
   * tokenIssuedAtSeconds를 주면 그 시각에 발급된 토큰이 현재 동의로 유효한지까지 본다.
   * 생략하면 동의 행이 있는지만 본다.
   */
  hasConsent(
    userId: string,
    clientId: string,
    tokenIssuedAtSeconds?: number | null,
  ): Promise<boolean>;
  list(userId: string): Promise<McpConnection[]>;
  /** 동의를 지우고 그 클라이언트의 토큰을 폐기한다. 지운 동의가 있었으면 true. */
  revoke(userId: string, clientId: string, now: number): Promise<boolean>;
  /**
   * 내 연결을 해제하고, 다른 사람의 동의가 없으면 앱 등록까지 지운다.
   * 내 동의가 없으면 아무것도 지우지 않고 null.
   */
  removeRegistration(
    userId: string,
    clientId: string,
    now: number,
  ): Promise<{ clientDeleted: boolean } | null>;
  /**
   * 등록된 앱을 한 번도 안 쓰인 것까지 최근 등록 순으로 준다. MCP_CLIENT_LIST_LIMIT을 넘으면
   * 연결된 앱을 먼저 담고 나머지를 최근 등록된 것으로 채운다.
   */
  listClients(): Promise<McpClientRegistration[]>;
  /** 앱 등록과 모든 사람의 동의·토큰을 지운다. 지운 등록이 있었으면 true. */
  deleteClient(clientId: string): Promise<boolean>;
  getClient(clientId: string): Promise<{
    clientId: string;
    name: string | null;
    uri: string | null;
  } | null>;
}

type ConnectionDatabase = Pick<D1Database, "prepare" | "batch">;

type ConnectionRow = {
  client_id: string;
  name: string | null;
  uri: string | null;
  scopes: string | null;
  created_at: number | null;
  updated_at: number | null;
};

type ClientRow = {
  client_id: string;
  name: string | null;
  uri: string | null;
  redirect_uris: string | null;
  created_at: number | null;
  connected_user_count: number;
  last_authorized_at: number | null;
};

const parseStringArray = (value: string | null): string[] => {
  if (!value) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
};

/**
 * 내 동의를 지우고 내 토큰을 폐기하는 문장들. 첫 문장이 지운 동의 수를 센다.
 * 아직 토큰으로 바꾸지 않은 인가 코드(최대 10분)도 지운다. 남기면 해제한 뒤에 새 토큰을 받을 수 있다.
 */
const prepareRevocation = (
  database: ConnectionDatabase,
  userId: string,
  clientId: string,
  now: number,
): D1PreparedStatement[] => [
  database
    .prepare("DELETE FROM oauth_consent WHERE user_id = ? AND client_id = ?")
    .bind(userId, clientId),
  database
    .prepare(
      "UPDATE oauth_refresh_token SET revoked = ? WHERE user_id = ? AND client_id = ? AND revoked IS NULL",
    )
    .bind(now, userId, clientId),
  database
    .prepare(
      "UPDATE oauth_access_token SET revoked = ? WHERE user_id = ? AND client_id = ? AND revoked IS NULL",
    )
    .bind(now, userId, clientId),
  database
    .prepare(
      `
      DELETE FROM verification
      WHERE CASE WHEN json_valid(value) THEN
        json_extract(value, '$.type') = 'authorization_code'
        AND json_extract(value, '$.userId') = ?
        AND json_extract(value, '$.query.client_id') = ?
      END
      `,
    )
    .bind(userId, clientId),
];

/**
 * Better Auth oauth-provider 테이블을 직접 읽고 쓴다. delete-consent 엔드포인트는
 * 리프레시 토큰을 남기므로 연결 해제는 여기서 동의 삭제와 토큰 폐기를 한 batch로 처리한다.
 */
export const createD1McpConnectionStore = (
  database: ConnectionDatabase,
): McpConnectionStore => ({
  async hasConsent(userId, clientId, tokenIssuedAtSeconds) {
    const row = await database
      .prepare(
        "SELECT created_at FROM oauth_consent WHERE user_id = ? AND client_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .bind(userId, clientId)
      .first<{ created_at: number | null }>();
    if (row === null) {
      return false;
    }
    if (tokenIssuedAtSeconds === undefined) {
      return true;
    }
    return isTokenIssuedUnderConsent(
      tokenIssuedAtSeconds,
      row.created_at === null ? null : Number(row.created_at),
    );
  },

  async list(userId) {
    const result = await database
      .prepare(
        `
        SELECT c.client_id, oc.name, oc.uri, c.scopes, c.created_at, c.updated_at
        FROM oauth_consent c
        LEFT JOIN oauth_client oc ON oc.client_id = c.client_id
        WHERE c.user_id = ?
        ORDER BY c.updated_at DESC
        `,
      )
      .bind(userId)
      .all<ConnectionRow>();
    return result.results.map((row) => ({
      clientId: row.client_id,
      clientName: row.name,
      clientUri: row.uri,
      scopes: parseStringArray(row.scopes),
      connectedAt: Number(row.created_at ?? 0),
      updatedAt: Number(row.updated_at ?? row.created_at ?? 0),
    }));
  },

  async revoke(userId, clientId, now) {
    const [deleted] = await database.batch(
      prepareRevocation(database, userId, clientId, now),
    );
    return Number(deleted?.meta.changes ?? 0) > 0;
  },

  async removeRegistration(userId, clientId, now) {
    // 등록을 먼저 지운다. 동의를 먼저 지우면 "원래 내 동의가 있었는지"를 조건으로 쓸 수 없어,
    // 아무도 안 쓰는 등록을 연결한 적 없는 부원이 지우게 된다. 동의와 토큰은 FK로 함께 지워진다.
    const [client, consent] = await database.batch([
      database
        .prepare(
          `
          DELETE FROM oauth_client
          WHERE client_id = ?1
            AND EXISTS (
              SELECT 1 FROM oauth_consent WHERE client_id = ?1 AND user_id = ?2
            )
            AND NOT EXISTS (
              SELECT 1 FROM oauth_consent WHERE client_id = ?1 AND user_id IS NOT ?2
            )
          `,
        )
        .bind(clientId, userId),
      ...prepareRevocation(database, userId, clientId, now),
    ]);
    if (Number(client?.meta.changes ?? 0) > 0) {
      return { clientDeleted: true };
    }
    return Number(consent?.meta.changes ?? 0) > 0
      ? { clientDeleted: false }
      : null;
  },

  async listClients() {
    // 마지막 인증은 동의하거나 토큰을 새로 받은 시각 중 가장 늦은 것이다. 마지막으로 쓴 시각은
    // 알 수 없다: 액세스 토큰(JWT)은 저장되지 않고, offline_access 없이 인가한 앱은 리프레시
    // 토큰도 없어 매일 써도 이 값이 동의한 때에 머문다.
    // 상한은 연결된 앱부터 채운다. 등록이 로그인 없이 열려 있어, 최근 순으로만 자르면 새 등록이
    // 쌓였을 때 실제로 쓰는 앱이 목록에서 밀려난다. 승인되지 않은 계정의 동의는 연결로 치지 않는다.
    const result = await database
      .prepare(
        `
        SELECT c.*,
          (
            SELECT COUNT(DISTINCT user_id) FROM oauth_consent WHERE client_id = c.client_id
          ) AS connected_user_count,
          (
            SELECT MAX(authorized_at) FROM (
              SELECT updated_at AS authorized_at FROM oauth_consent WHERE client_id = c.client_id
              UNION ALL
              SELECT created_at FROM oauth_refresh_token WHERE client_id = c.client_id
              UNION ALL
              SELECT created_at FROM oauth_access_token WHERE client_id = c.client_id
            )
          ) AS last_authorized_at
        FROM (
          SELECT client_id, name, uri, redirect_uris, created_at
          FROM oauth_client
          ORDER BY
            EXISTS (
              SELECT 1 FROM oauth_consent
              JOIN user ON user.id = oauth_consent.user_id
              WHERE oauth_consent.client_id = oauth_client.client_id
                AND COALESCE(user.role, 'unverified') <> 'unverified'
                AND user.deleted_at IS NULL
            ) DESC,
            created_at DESC
          LIMIT ?
        ) c
        ORDER BY c.created_at DESC
        `,
      )
      .bind(MCP_CLIENT_LIST_LIMIT)
      .all<ClientRow>();
    return result.results.map((row) => ({
      clientId: row.client_id,
      clientName: row.name,
      clientUri: row.uri,
      redirectUris: parseStringArray(row.redirect_uris),
      createdAt: row.created_at === null ? null : Number(row.created_at),
      connectedUserCount: Number(row.connected_user_count),
      lastAuthorizedAt:
        row.last_authorized_at === null ? null : Number(row.last_authorized_at),
    }));
  },

  async deleteClient(clientId) {
    // 동의·리프레시 토큰·액세스 토큰은 oauth_client를 가리키는 FK(ON DELETE CASCADE)로 지워진다.
    const result = await database
      .prepare("DELETE FROM oauth_client WHERE client_id = ?")
      .bind(clientId)
      .run();
    return Number(result.meta.changes ?? 0) > 0;
  },

  async getClient(clientId) {
    const row = await database
      .prepare(
        "SELECT client_id, name, uri FROM oauth_client WHERE client_id = ? AND (disabled IS NULL OR disabled = 0) LIMIT 1",
      )
      .bind(clientId)
      .first<{ client_id: string; name: string | null; uri: string | null }>();
    return row
      ? { clientId: row.client_id, name: row.name, uri: row.uri }
      : null;
  },
});

export const createMemoryMcpConnectionStore = (
  seed: Array<{
    userId: string;
    clientId: string;
    clientName?: string;
    connectedAt?: number;
  }> = [],
  /** 아무도 연결하지 않은 등록. seed의 앱은 따로 적지 않아도 등록된 것으로 본다. */
  unusedClients: Array<{
    clientId: string;
    clientName: string;
    redirectUris: string[];
    createdAt: number;
  }> = [],
): McpConnectionStore => {
  const clients = new Map<
    string,
    Omit<McpClientRegistration, "connectedUserCount" | "lastAuthorizedAt">
  >();
  for (const client of unusedClients) {
    clients.set(client.clientId, { ...client, clientUri: null });
  }
  const consents = new Map<string, McpConnection & { userId: string }>();
  const key = (userId: string, clientId: string) =>
    `${userId}\u0000${clientId}`;
  for (const entry of seed) {
    clients.set(entry.clientId, {
      clientId: entry.clientId,
      clientName: entry.clientName ?? null,
      clientUri: null,
      redirectUris: [],
      createdAt: null,
    });
    consents.set(key(entry.userId, entry.clientId), {
      userId: entry.userId,
      clientId: entry.clientId,
      clientName: entry.clientName ?? null,
      clientUri: null,
      scopes: ["openid", "mcp"],
      connectedAt: entry.connectedAt ?? 0,
      updatedAt: entry.connectedAt ?? 0,
    });
  }

  const consentsOf = (clientId: string) =>
    [...consents.values()].filter((entry) => entry.clientId === clientId);

  return {
    async hasConsent(userId, clientId, tokenIssuedAtSeconds) {
      const consent = consents.get(key(userId, clientId));
      if (!consent) {
        return false;
      }
      return (
        tokenIssuedAtSeconds === undefined ||
        isTokenIssuedUnderConsent(tokenIssuedAtSeconds, consent.connectedAt)
      );
    },
    async list(userId) {
      return [...consents.values()]
        .filter((consent) => consent.userId === userId)
        .map(({ userId: _userId, ...connection }) => connection);
    },
    async revoke(userId, clientId) {
      return consents.delete(key(userId, clientId));
    },
    async removeRegistration(userId, clientId) {
      if (!consents.delete(key(userId, clientId))) {
        return null;
      }
      return {
        clientDeleted:
          consentsOf(clientId).length === 0 && clients.delete(clientId),
      };
    },
    async listClients() {
      return [...clients.values()]
        .sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
        .map((client) => {
          const used = consentsOf(client.clientId);
          return {
            ...client,
            connectedUserCount: used.length,
            lastAuthorizedAt:
              used.length === 0
                ? null
                : Math.max(...used.map((entry) => entry.updatedAt)),
          };
        });
    },
    async deleteClient(clientId) {
      for (const consent of consentsOf(clientId)) {
        consents.delete(key(consent.userId, clientId));
      }
      return clients.delete(clientId);
    },
    async getClient(clientId) {
      const client = clients.get(clientId);
      return client
        ? { clientId, name: client.clientName, uri: client.clientUri }
        : null;
    },
  };
};
