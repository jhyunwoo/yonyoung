import type { Actor } from "../authorization/types";

type RuntimeBindingOverrides = {
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  SENTRY_RELEASE?: string;
  DB?: D1Database;
  db?: D1Database;
  R2?: R2Bucket;
  r2?: R2Bucket;
  PUBLIC_API_CACHE?: KVNamespace;
  PERF_ANALYTICS?: AnalyticsEngineDataset;
  PAGE_VIEW_RATE_LIMITER?: RateLimit;
  /** 익명 OAuth 클라이언트 등록(DCR) 횟수 제한 */
  OAUTH_REGISTER_RATE_LIMITER?: RateLimit;
  /** OAuth 토큰 발급·갱신 횟수 제한 */
  OAUTH_TOKEN_RATE_LIMITER?: RateLimit;
  /** 익명 로그인 시작(sign-in) 횟수 제한 */
  AUTH_SIGN_IN_RATE_LIMITER?: RateLimit;
  /** 회원 프로필 업로드 URL 발급 횟수 제한(회원별) */
  PROFILE_UPLOAD_RATE_LIMITER?: RateLimit;
  /** 공개 조회수 읽기 횟수 제한(방문자별) */
  VIEW_COUNTS_RATE_LIMITER?: RateLimit;
  /** 캐시에 없는 공개 읽기 횟수 제한(방문자별) */
  PUBLIC_READ_RATE_LIMITER?: RateLimit;
  /** 방문자 분석 조회 횟수 제한(회원별) */
  VISITOR_INSIGHTS_RATE_LIMITER?: RateLimit;
  /** 웹 BFF가 전달한 방문자 IP를 신뢰하기 위한 공유 비밀 (Worker secret, 선택) */
  PROXY_CLIENT_IP_SECRET?: string;
  /** "true"일 때만 R2 고아 객체 정리가 실제로 삭제한다(기본 dry-run). */
  R2_ORPHAN_SWEEP_ENABLED?: string;
  BETTER_AUTH_URL?: string;
  BETTER_AUTH_TRUSTED_ORIGINS?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_EMAIL_AND_PASSWORD_ENABLED?: string;
  /** MCP 보호 리소스 URL. 토큰 audience로 쓴다. 예: https://api.yonyoung.moveto.kr/mcp */
  MCP_RESOURCE_URL?: string;
  /** 액세스 토큰 issuer. 웹 도메인의 Better Auth 경로. 예: https://yonyoung.yonsei.ac.kr/api/auth */
  MCP_AUTH_ISSUER?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  R2_S3_ENDPOINT?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET?: string;
  R2_PUBLIC_BASE_URL?: string;
  R2_PUBLIC_URL_SIGNING_SECRET?: string;
  R2_PUBLIC_URL_SIGNING_SECRET_PREVIOUS?: string;
  DOCS_ENABLED?: string;
  DOCS_AUTH_IN_PROD?: string;
  D1_SESSION_CONSISTENCY?: string;
  D1_WRITE_RETRY_ENABLED?: string;
  D1_WRITE_RETRY_MAX_RETRIES?: string;
  D1_WRITE_RETRY_BASE_DELAY_MS?: string;
  D1_WRITE_RETRY_MAX_DELAY_MS?: string;
  PERF_ANALYTICS_ENABLED?: string;
  PERF_ANALYTICS_SAMPLE_RATE?: string;
  CSP_REPORT_ONLY?: string;
};

// Wrangler emits literal string types for vars declared in wrangler.jsonc.
// Runtime/test overrides legitimately use other validated values, so replace
// those generated keys instead of intersecting them with their literals.
export type Bindings = Omit<CloudflareBindings, keyof RuntimeBindingOverrides> &
  RuntimeBindingOverrides;

export type AppBindings = Bindings;

export type AppVariables = {
  actor: Actor | null;
  requestId: string;
  correlationId: string;
  startedAt: number;
  cacheStatus: "hit" | "miss" | "stale" | "bypass" | "skip-store" | null;
  actorResolved: boolean;
  dataService: unknown;
};

export type HonoAppEnv = {
  Bindings: Bindings;
  Variables: AppVariables;
};
