import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { Context } from "hono";
import { resolveTrustedClientIp } from "../shared/http/client-ip";
import {
  getActorFromSession,
  loadActorByUserId,
} from "../platform/auth/session";
import {
  createBetterAuthMcpAuthenticator,
  type McpRequestAuthenticator,
} from "../platform/auth/mcp-auth";
import {
  createD1McpConnectionStore,
  type McpConnectionStore,
} from "../platform/auth/mcp-connection-store";
import { createAuth } from "../platform/auth/better-auth";
import { type Actor } from "../shared/authorization/types";
import type { ResolveActor } from "../shared/http/route-guards";
import type { HonoAppEnv } from "../shared/env/bindings";
import { parseBooleanEnv, parseNumberEnv } from "../shared/env/env";
import { resolveD1Database } from "../platform/db/client";
import { resolveR2Bucket } from "../platform/storage/r2-client";
import { deleteUnreferencedObjects } from "../platform/storage/removed-upload-cleanup";
import {
  readUploadedUsage,
  type UploadedUsage,
} from "../platform/storage/uploaded-usage";
import {
  type MultipartUploadStateStore,
  type PresignService,
  type UploadReservationStore,
} from "../features/uploads/upload.model";
import { createR2PresignService } from "../features/uploads/r2-presign-service";
import type { OpenAPIDocument } from "./docs/merge";
import { getDbDataService, type DataService } from "./data-service";
import { resolveDocsEnabled } from "../shared/env/runtime-env";
import {
  createD1SequentialSession,
  resolveD1SessionMode,
} from "../platform/db/d1-session";
import { createRetryingD1Database } from "../platform/db/d1-client";
import {
  invalidateR2UsageCache,
  readR2TotalUsageBytesCached,
  type R2UsageScanResult,
} from "../platform/storage/r2-usage";
import { createD1ViewCountStore } from "../features/page-views/view-counts";
import type { ViewCountStore } from "../features/page-views/page-view.model";
import { createD1MultipartUploadStateStore } from "../features/uploads/multipart-state";
import { createD1UploadReservationStore } from "../features/uploads/upload-reservation";
import { holdCapacityForDeletedUploads } from "../features/uploads/upload-capacity.service";

export type GetDataService = (c: Context<HonoAppEnv>) => DataService;

export type GetPresignService = (c: Context<HonoAppEnv>) => PresignService;

export type ReadR2TotalUsageBytes = (
  c: Context<HonoAppEnv>,
) => Promise<R2UsageScanResult>;

export type GetAuthOpenApiSchema = (
  c: Context<HonoAppEnv>,
) => Promise<OpenAPIDocument>;

export type IsDocsEnabled = (c: Context<HonoAppEnv>) => boolean;

export type AllowPageViewWrite = (c: Context<HonoAppEnv>) => Promise<boolean>;

export type AppDependencies = {
  resolveActor: ResolveActor;
  getDataService: GetDataService;
  getPresignService: GetPresignService;
  readR2TotalUsageBytes: ReadR2TotalUsageBytes;
  getAuthOpenApiSchema: GetAuthOpenApiSchema;
  isDocsEnabled: IsDocsEnabled;
  getViewCountStore: (c: Context<HonoAppEnv>) => ViewCountStore;
  allowPageViewWrite: AllowPageViewWrite;
  getMultipartUploadStateStore: (
    c: Context<HonoAppEnv>,
  ) => MultipartUploadStateStore;
  getUploadReservationStore: (c: Context<HonoAppEnv>) => UploadReservationStore;
  /** 키가 keyPrefix로 시작하는 업로드 객체의 크기. 없으면 null. */
  findUploadedObjectSize: (
    c: Context<HonoAppEnv>,
    keyPrefix: string,
  ) => Promise<number | null>;
  /** 키가 keyPrefix로 시작하는 업로드 객체의 크기 합과 개수. */
  readUploadedUsage: (
    c: Context<HonoAppEnv>,
    keyPrefix: string,
  ) => Promise<UploadedUsage>;
  /** 주어진 객체 키 가운데 살아 있는 행이 더는 가리키지 않는 것을 R2에서 지운다. */
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
  authenticateMcpRequest: McpRequestAuthenticator;
  loadActorByUserId: (
    c: Context<HonoAppEnv>,
    userId: string,
  ) => Promise<Actor | null>;
  getMcpConnectionStore: (c: Context<HonoAppEnv>) => McpConnectionStore;
  verifyOAuthConsentQuery: (
    c: Context<HonoAppEnv>,
    query: string,
  ) => Promise<boolean>;
};

// 업로드 예약이 사용하는 관측 신선도 창(30초)보다 짧게 유지한다.
// 캐시 항목은 대시보드와 공유하므로 저장 TTL이 아니라 읽는 쪽의 허용 나이로 강제한다.
const UPLOAD_USAGE_MAX_AGE_MS = 15_000;

const createRequestDatabase = (c: Context<HonoAppEnv>) => {
  const database = resolveD1Database(c.env);
  const sessionMode = resolveD1SessionMode(c.env.D1_SESSION_CONSISTENCY);
  const session = createD1SequentialSession(database, {
    mode: sessionMode,
  });

  const retryEnabled = parseBooleanEnv(c.env.D1_WRITE_RETRY_ENABLED, true);
  return createRetryingD1Database(session.database, {
    enabled: retryEnabled,
    options: {
      maxRetries: parseNumberEnv(c.env.D1_WRITE_RETRY_MAX_RETRIES, 2),
      baseDelayMs: parseNumberEnv(c.env.D1_WRITE_RETRY_BASE_DELAY_MS, 25),
      maxDelayMs: parseNumberEnv(c.env.D1_WRITE_RETRY_MAX_DELAY_MS, 500),
    },
  });
};

export const createDefaultDependencies = (): AppDependencies => ({
  resolveActor: getActorFromSession,
  isDocsEnabled: (c) => resolveDocsEnabled(c.env),
  getDataService: (c) => {
    const cached = c.get("dataService") as DataService | null;
    if (cached) {
      return cached;
    }

    const dataService = getDbDataService(
      createRequestDatabase(c) as D1Database,
    );
    c.set("dataService", dataService);
    return dataService;
  },
  getPresignService: (c) => createR2PresignService(c.env),
  // 업로드마다 전체 버킷을 다시 스캔하지 않도록 짧은 TTL 캐시를 사용한다.
  // 실제 한도 집행은 활성 예약 합계를 더하는 D1 트리거가 담당한다.
  readR2TotalUsageBytes: (c) =>
    readR2TotalUsageBytesCached(resolveR2Bucket(c.env), {
      maxAgeMs: UPLOAD_USAGE_MAX_AGE_MS,
      bucketName: c.env.R2_BUCKET,
    }),
  getViewCountStore: (c) => createD1ViewCountStore(createRequestDatabase(c)),
  allowPageViewWrite: async (c) => {
    const limiter = c.env.PAGE_VIEW_RATE_LIMITER;
    if (!limiter) {
      // Analytics writes are optional. Missing production admission control
      // must fail closed while preserving the public endpoint response shape.
      return false;
    }

    const clientKey = resolveTrustedClientIp(c);
    try {
      const result = await limiter.limit({
        key: `anonymous-page-view:${clientKey}`,
      });
      return result.success;
    } catch {
      return false;
    }
  },
  getMultipartUploadStateStore: (c) =>
    createD1MultipartUploadStateStore(createRequestDatabase(c)),
  getUploadReservationStore: (c) =>
    createD1UploadReservationStore(createRequestDatabase(c)),
  findUploadedObjectSize: async (c, keyPrefix) => {
    const listing = await resolveR2Bucket(c.env).list({
      prefix: keyPrefix,
      limit: 1,
    });
    return listing.objects[0]?.size ?? null;
  },
  readUploadedUsage: (c, keyPrefix) =>
    readUploadedUsage(resolveR2Bucket(c.env), keyPrefix),
  deleteUnreferencedUploads: async (c, keys) => {
    const database = resolveD1Database(c.env);
    const deleted = await deleteUnreferencedObjects({
      database,
      bucket: resolveR2Bucket(c.env),
      keys,
      holdCapacity: (objects) =>
        holdCapacityForDeletedUploads(
          createD1UploadReservationStore(database),
          objects,
          c.get("actor")?.id ?? null,
        ),
    });
    // 지운 직후 대시보드 사용량이 캐시된 옛 수치(최대 5분)로 남지 않게 한다.
    if (deleted.length > 0) {
      await invalidateR2UsageCache({ bucketName: c.env.R2_BUCKET });
    }
  },
  authenticateMcpRequest: createBetterAuthMcpAuthenticator((c) =>
    createAuth(resolveD1Database(c.env), c.env).api.getJwks(),
  ),
  loadActorByUserId: (c, userId) =>
    loadActorByUserId(resolveD1Database(c.env), userId),
  getMcpConnectionStore: (c) =>
    createD1McpConnectionStore(resolveD1Database(c.env)),
  // 동의 화면에 띄울 정보도 Better Auth가 서명한 쿼리일 때만 준다(문서 권장).
  verifyOAuthConsentQuery: async (c, query) => {
    const auth = createAuth(resolveD1Database(c.env), c.env);
    const { secret } = await auth.$context;
    return verifyOAuthQueryParams(query, secret);
  },
  getAuthOpenApiSchema: async (c) => {
    const database = resolveD1Database(c.env);
    const auth = createAuth(database, c.env);
    const request = new Request(
      new URL("/api/auth/open-api/generate-schema", c.req.url),
      {
        method: "GET",
        headers: c.req.raw.headers,
      },
    );
    const response = await auth.handler(request);
    if (!response.ok) {
      throw new Error("인증 OpenAPI 스키마 조회에 실패했습니다.");
    }
    return (await response.json()) as OpenAPIDocument;
  },
});
