const DAY_MS = 24 * 60 * 60 * 1000;
const UNUSED_CLIENT_RETENTION_MS = 7 * DAY_MS;
const ROTATED_TOKEN_RETENTION_MS = 7 * DAY_MS;
const EXPIRED_TOKEN_GRACE_MS = DAY_MS;

/**
 * 더 쓰일 수 없는 OAuth 행을 지운다. 클라이언트 등록은 로그인 없이 열려 있고 리프레시 토큰은 갱신할
 * 때마다 행이 하나 늘어나므로, 지우지 않으면 D1이 끝없이 커진다.
 *
 * - 토큰: 만료된 지 1일이 지난 것. 연결을 해제한 토큰도 만료될 때까지는 남아 마지막 인증 시각을 보여준다.
 * - 새 토큰으로 교체된 리프레시 토큰: 교체된 지 7일이 지난 것. 그 안에 옛 토큰이 다시 쓰이면
 *   Better Auth가 도난으로 보고 연결을 끊으므로 바로 지우지 않는다.
 * - 등록: 7일이 지나도록 동의도 토큰도 없는 것.
 * - 동의: 승인되지 않았거나 삭제된 계정의 것. 동의가 남아 있으면 인가가 동의 화면(역할 검사)을 건너뛴다.
 *
 * 등록할 때 더는 받지 않는 로그아웃 알림 주소도 전에 등록된 앱에서 지운다.
 */
export const purgeStaleOAuthRows = async (
  database: Pick<D1Database, "prepare" | "batch">,
  now: number,
): Promise<void> => {
  await database.batch([
    database
      .prepare("DELETE FROM oauth_access_token WHERE expires_at < ?")
      .bind(now - EXPIRED_TOKEN_GRACE_MS),
    database
      .prepare(
        "DELETE FROM oauth_refresh_token WHERE expires_at < ? OR rotated_at < ?",
      )
      .bind(now - EXPIRED_TOKEN_GRACE_MS, now - ROTATED_TOKEN_RETENTION_MS),
    // 재시도용으로 30초 동안만 쓰는 응답 사본이다. 행에서 가장 큰 값이라 먼저 비운다.
    database
      .prepare(
        "UPDATE oauth_refresh_token SET rotation_replay_response = NULL WHERE rotation_replay_response IS NOT NULL AND rotation_replay_expires_at < ?",
      )
      .bind(now),
    database.prepare(
      "UPDATE oauth_client SET backchannel_logout_uri = NULL, backchannel_logout_session_required = NULL WHERE backchannel_logout_uri IS NOT NULL",
    ),
    database.prepare(
      `
      DELETE FROM oauth_consent
      WHERE user_id IN (
        SELECT id FROM user
        WHERE COALESCE(role, 'unverified') = 'unverified' OR deleted_at IS NOT NULL
      )
      `,
    ),
    database
      .prepare(
        `
        DELETE FROM oauth_client
        WHERE created_at < ?
          AND NOT EXISTS (SELECT 1 FROM oauth_consent WHERE client_id = oauth_client.client_id)
          AND NOT EXISTS (SELECT 1 FROM oauth_refresh_token WHERE client_id = oauth_client.client_id)
          AND NOT EXISTS (SELECT 1 FROM oauth_access_token WHERE client_id = oauth_client.client_id)
        `,
      )
      .bind(now - UNUSED_CLIENT_RETENTION_MS),
  ]);
};
