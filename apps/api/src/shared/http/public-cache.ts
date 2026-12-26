import { type Context } from "hono";
import type { HonoAppEnv } from "../env/bindings";
import { AppError } from "../errors/AppError";
import { runInBackground } from "./background-task";
import { isTrustedProxyRequest, resolveTrustedClientIp } from "./client-ip";

const PUBLIC_CACHE_TTL_SECONDS = 120;
const PUBLIC_CACHE_STALE_REVALIDATE_SECONDS = 300;
const PUBLIC_CACHE_MAX_AGE_SECONDS = 30;
const PUBLIC_CACHE_KV_EXPIRATION_TTL_SECONDS =
  PUBLIC_CACHE_TTL_SECONDS + PUBLIC_CACHE_STALE_REVALIDATE_SECONDS + 60;
const PUBLIC_CACHE_KV_READ_CACHE_TTL_SECONDS = 30;
const PUBLIC_CACHE_KV_KEY_PREFIX = "public-api:v1:";
const PUBLIC_CACHE_KV_ENVELOPE_VERSION = 1;
const CACHE_STATUS_HEADER = "X-Public-Cache-Status";
const CACHE_SOURCE_HEADER = "X-Public-Cache-Source";
const CACHED_AT_HEADER = "X-Public-Cache-Cached-At";
const CACHEABLE_RESPONSE_FORBIDDEN_HEADERS = ["set-cookie"] as const;
const PERSONALIZATION_HEADERS = ["authorization", "cookie"] as const;
const TRANSIENT_RESPONSE_HEADERS = [
  CACHE_STATUS_HEADER.toLowerCase(),
  CACHE_SOURCE_HEADER.toLowerCase(),
  "server-timing",
  "x-correlation-id",
  "x-request-id",
  "x-response-time",
] as const;

type PublicCacheStatus = "hit" | "miss" | "stale" | "bypass" | "skip-store";
type PublicCacheSource = "edge" | "kv" | "origin" | "bypass";

type KvCachedResponseEnvelope = {
  version: typeof PUBLIC_CACHE_KV_ENVELOPE_VERSION;
  cachedAt: number;
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
  body: string;
};

export const PUBLIC_CACHE_CONTROL = `public, max-age=${PUBLIC_CACHE_MAX_AGE_SECONDS}, s-maxage=${PUBLIC_CACHE_TTL_SECONDS}`;

const getDefaultCache = (): Cache | null => {
  const cacheStorage = (
    globalThis as typeof globalThis & {
      caches?: CacheStorage & { default?: Cache };
    }
  ).caches;
  return cacheStorage?.default ?? null;
};

const getKvCache = (c: Context<HonoAppEnv>): KVNamespace | null =>
  c.env?.PUBLIC_API_CACHE ?? null;

const hasHeaderValue = (
  headers: Headers,
  names: readonly string[],
): boolean => {
  return names.some((name) => {
    const value = headers.get(name);
    return typeof value === "string" && value.trim().length > 0;
  });
};

const shouldBypassPublicCache = (request: Request): boolean =>
  hasHeaderValue(request.headers, PERSONALIZATION_HEADERS);

/**
 * 웹 서버(Next.js)의 공개 읽기는 `?fresh=1`을 붙인다.
 *
 * 웹은 관리자 쓰기 직후 `updateTag`로 자기 캐시를 버리고 곧바로 다시 읽는데, 그 요청이
 * 여기 엣지/KV 캐시(최대 120초 + stale 300초)에 걸리면 수정 전 데이터를 받아 며칠짜리
 * Next 캐시에 다시 굽는다. 이 요청은 어떤 캐시 계층도 읽거나 쓰지 않고, 응답을
 * `no-store`로 표시해 엔트리포인트 캐시(Workers Caching)에도 남지 않게 한다.
 */
export const PUBLIC_CACHE_FRESH_QUERY_PARAM = "fresh";

const isFreshReadRequest = (request: Request): boolean =>
  new URL(request.url).searchParams.get(PUBLIC_CACHE_FRESH_QUERY_PARAM) === "1";

const PUBLIC_FRESH_CACHE_CONTROL = "private, no-store, max-age=0";

const isCacheableResponse = (response: Response): boolean => {
  if (!response.ok) {
    return false;
  }

  return !hasHeaderValue(
    response.headers,
    CACHEABLE_RESPONSE_FORBIDDEN_HEADERS,
  );
};

const addCacheResultHeaders = (
  response: Response,
  status: PublicCacheStatus,
  source: PublicCacheSource,
): Response => {
  const headers = new Headers(response.headers);
  headers.set(CACHE_STATUS_HEADER, status);
  headers.set(CACHE_SOURCE_HEADER, source);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const annotateCacheMetadata = (
  response: Response,
  cachedAtMs: number,
): Response => {
  if (!isCacheableResponse(response)) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", PUBLIC_CACHE_CONTROL);
  headers.set(CACHED_AT_HEADER, `${cachedAtMs}`);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

const readCachedAt = (response: Response): number | null => {
  const value = response.headers.get(CACHED_AT_HEADER);
  if (!value) {
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
};

const isFreshCache = (cachedAt: number, now: number): boolean =>
  now - cachedAt <= PUBLIC_CACHE_TTL_SECONDS * 1000;

const isStaleButRevalidatable = (cachedAt: number, now: number): boolean =>
  now - cachedAt <=
  (PUBLIC_CACHE_TTL_SECONDS + PUBLIC_CACHE_STALE_REVALIDATE_SECONDS) * 1000;

const setCacheStatusVariable = (
  c: Context<HonoAppEnv>,
  status: PublicCacheStatus,
) => {
  c.set("cacheStatus", status);
};

export type PublicCacheOptions = {
  /**
   * 라우트가 실제로 읽는(그리고 스키마로 검증한) 쿼리. 캐시 키에는 이것만 넣는다 — 라우트가
   * 읽지 않는 쿼리까지 넣으면 `?scope=<임의값>`만 바꿔도 매번 새 항목이 되어 요청마다 D1 조회와
   * KV 쓰기가 일어난다. 쿼리를 읽는 라우트가 빠뜨리면 서로 다른 쿼리가 한 항목을 공유한다.
   */
  keyQueryParams?: readonly string[];
  /**
   * `buildResponse`가 끝난 뒤 불러 결과를 저장할지 정한다. 응답 헤더로 알리지 않는다 — 뒤에서 도는
   * 재조회의 `c.json`은 먼저 나간 응답의 헤더(`no-store` 포함)를 물려받는다.
   */
  shouldStore?: () => boolean;
};

const toCacheKeyUrl = (
  requestUrl: string,
  keyQueryParams: readonly string[],
): URL => {
  const requested = new URL(requestUrl);
  const keyUrl = new URL(requested.pathname, requested.origin);
  for (const name of keyQueryParams) {
    const value = requested.searchParams.get(name);
    if (value !== null) {
      keyUrl.searchParams.set(name, value);
    }
  }
  return keyUrl;
};

const createEdgeCacheKey = (keyUrl: URL): Request =>
  new Request(keyUrl, { method: "GET" });

const createKvCacheKey = (url: URL): string | null => {
  const sortedSearch = new URLSearchParams(
    [...url.searchParams.entries()].sort(
      ([leftKey, leftValue], [rightKey, rightValue]) => {
        const keyComparison = leftKey.localeCompare(rightKey);
        return keyComparison !== 0
          ? keyComparison
          : leftValue.localeCompare(rightValue);
      },
    ),
  ).toString();
  const key = `${PUBLIC_CACHE_KV_KEY_PREFIX}${url.pathname}${
    sortedSearch ? `?${sortedSearch}` : ""
  }`;

  // Workers KV keys are limited to 512 bytes. Public API routes are normally
  // well below this; oversized query strings simply skip the KV tier.
  return new TextEncoder().encode(key).byteLength <= 512 ? key : null;
};

const isKvCachedResponseEnvelope = (
  value: unknown,
): value is KvCachedResponseEnvelope => {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<KvCachedResponseEnvelope>;
  return (
    candidate.version === PUBLIC_CACHE_KV_ENVELOPE_VERSION &&
    typeof candidate.cachedAt === "number" &&
    Number.isFinite(candidate.cachedAt) &&
    candidate.cachedAt > 0 &&
    typeof candidate.status === "number" &&
    Number.isInteger(candidate.status) &&
    candidate.status >= 200 &&
    candidate.status <= 299 &&
    typeof candidate.statusText === "string" &&
    typeof candidate.body === "string" &&
    Array.isArray(candidate.headers) &&
    candidate.headers.every(
      (header) =>
        Array.isArray(header) &&
        header.length === 2 &&
        typeof header[0] === "string" &&
        typeof header[1] === "string",
    )
  );
};

const responseFromKvEnvelope = (
  envelope: KvCachedResponseEnvelope,
): Response => {
  const headers = new Headers(envelope.headers);
  headers.set(CACHED_AT_HEADER, String(envelope.cachedAt));
  return new Response(envelope.body, {
    status: envelope.status,
    statusText: envelope.statusText,
    headers,
  });
};

const responseToKvEnvelope = async (
  response: Response,
): Promise<KvCachedResponseEnvelope | null> => {
  const cachedAt = readCachedAt(response);
  if (cachedAt === null || !isCacheableResponse(response)) {
    return null;
  }

  const headers = [...response.headers.entries()].filter(
    ([name]) =>
      !TRANSIENT_RESPONSE_HEADERS.includes(
        name.toLowerCase() as (typeof TRANSIENT_RESPONSE_HEADERS)[number],
      ),
  );

  return {
    version: PUBLIC_CACHE_KV_ENVELOPE_VERSION,
    cachedAt,
    status: response.status,
    statusText: response.statusText,
    headers,
    body: await response.clone().text(),
  };
};

const readFromKv = async (
  kv: KVNamespace,
  key: string,
): Promise<Response | null> => {
  try {
    const envelope = await kv.get<KvCachedResponseEnvelope>(key, {
      type: "json",
      cacheTtl: PUBLIC_CACHE_KV_READ_CACHE_TTL_SECONDS,
    });
    return isKvCachedResponseEnvelope(envelope)
      ? responseFromKvEnvelope(envelope)
      : null;
  } catch {
    return null;
  }
};

const writeToKv = async (
  kv: KVNamespace,
  key: string,
  response: Response,
): Promise<void> => {
  const envelope = await responseToKvEnvelope(response);
  if (!envelope) {
    return;
  }

  await kv.put(key, JSON.stringify(envelope), {
    expirationTtl: PUBLIC_CACHE_KV_EXPIRATION_TTL_SECONDS,
    metadata: {
      cachedAt: envelope.cachedAt,
      status: envelope.status,
      version: envelope.version,
    },
  });
};

const storeInAvailableCaches = async (input: {
  edgeCache: Cache | null;
  edgeKey: Request;
  kvCache: KVNamespace | null;
  kvKey: string | null;
  response: Response;
}): Promise<void> => {
  const tasks: Promise<unknown>[] = [];

  if (input.edgeCache) {
    tasks.push(input.edgeCache.put(input.edgeKey, input.response.clone()));
  }

  if (input.kvCache && input.kvKey) {
    tasks.push(writeToKv(input.kvCache, input.kvKey, input.response));
  }

  if (tasks.length === 0) {
    return;
  }

  await Promise.all(tasks);
};

const backfillEdgeCache = async (
  c: Context<HonoAppEnv>,
  cache: Cache,
  cacheKey: Request,
  response: Response,
): Promise<void> => {
  await runInBackground(c, cache.put(cacheKey, response.clone()), {
    fallback: "await",
  });
};

export const withPublicCacheHeaders = (response: Response): Response => {
  return annotateCacheMetadata(response, Date.now());
};

/**
 * 캐시에 없는 공개 읽기는 D1까지 간다. 없는 id를 계속 지어내면 매번 여기로 오므로 방문자별로
 * 횟수를 묶는다. 비밀이 없는 구성에서는 웹을 거친 방문자가 모두 한 IP로 보여 서로의 한도를 쓰게
 * 되므로 걸지 않는다. 한도 확인 실패와 바인딩이 없는 환경은 통과시킨다.
 */
const assertOriginReadAllowed = async (
  c: Context<HonoAppEnv>,
): Promise<void> => {
  if (!c.env?.PROXY_CLIENT_IP_SECRET?.trim()) {
    return;
  }

  const admission = await c.env.PUBLIC_READ_RATE_LIMITER?.limit({
    key: `public-read:${resolveTrustedClientIp(c)}`,
  }).catch(() => undefined);
  if (admission?.success === false) {
    throw AppError.tooManyRequests(
      "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    );
  }
};

const respondFromPublicCache = async (
  c: Context<HonoAppEnv>,
  buildResponse: () => Promise<Response>,
  options: PublicCacheOptions,
): Promise<Response> => {
  const request = c.req.raw;
  // 공유 비밀이 설정된 구성에서는 웹 서버가 보낸 fresh 요청만 캐시를 건너뛴다. 그렇지 않으면
  // 누구나 `?fresh=1`로 요청마다 D1을 읽게 만들 수 있다. 비밀이 없는 구성은 예전처럼 동작한다.
  const freshRequested = isFreshReadRequest(request);
  if (freshRequested && isTrustedProxyRequest(c) !== false) {
    setCacheStatusVariable(c, "bypass");
    const origin = await buildResponse();
    const headers = new Headers(origin.headers);
    headers.set("Cache-Control", PUBLIC_FRESH_CACHE_CONTROL);
    const fresh = new Response(origin.body, {
      status: origin.status,
      statusText: origin.statusText,
      headers,
    });
    return addCacheResultHeaders(fresh, "bypass", "origin");
  }

  if (shouldBypassPublicCache(request)) {
    setCacheStatusVariable(c, "bypass");
    const response = withPublicCacheHeaders(await buildResponse());
    return addCacheResultHeaders(response, "bypass", "bypass");
  }

  const edgeCache = getDefaultCache();
  const kvCache = getKvCache(c);
  const keyUrl = toCacheKeyUrl(c.req.url, options.keyQueryParams ?? []);
  const edgeKey = createEdgeCacheKey(keyUrl);
  const kvKey = createKvCacheKey(keyUrl);
  const now = Date.now();
  const isStorable = (response: Response): boolean =>
    isCacheableResponse(response) && (options.shouldStore?.() ?? true);

  if (edgeCache) {
    try {
      const cached = await edgeCache.match(edgeKey);
      if (cached) {
        const cachedAt = readCachedAt(cached);
        if (cachedAt !== null) {
          if (isFreshCache(cachedAt, now)) {
            setCacheStatusVariable(c, "hit");
            return addCacheResultHeaders(cached, "hit", "edge");
          }

          if (isStaleButRevalidatable(cachedAt, now)) {
            setCacheStatusVariable(c, "stale");
            await runInBackground(
              c,
              (async () => {
                const refreshed = annotateCacheMetadata(
                  await buildResponse(),
                  Date.now(),
                );
                if (!isStorable(refreshed)) {
                  return;
                }
                await storeInAvailableCaches({
                  edgeCache,
                  edgeKey,
                  kvCache,
                  kvKey,
                  response: refreshed,
                });
              })(),
            );
            return addCacheResultHeaders(cached, "stale", "edge");
          }
        }
      }
    } catch {
      // Edge cache failures must not prevent the KV/origin fallbacks.
    }
  }

  if (kvCache && kvKey) {
    const cached = await readFromKv(kvCache, kvKey);
    if (cached) {
      const cachedAt = readCachedAt(cached);
      if (cachedAt !== null) {
        if (isFreshCache(cachedAt, now)) {
          setCacheStatusVariable(c, "hit");
          if (edgeCache) {
            await backfillEdgeCache(c, edgeCache, edgeKey, cached);
          }
          return addCacheResultHeaders(cached, "hit", "kv");
        }

        if (isStaleButRevalidatable(cachedAt, now)) {
          setCacheStatusVariable(c, "stale");
          await runInBackground(
            c,
            (async () => {
              const refreshed = annotateCacheMetadata(
                await buildResponse(),
                Date.now(),
              );
              if (!isStorable(refreshed)) {
                return;
              }
              await storeInAvailableCaches({
                edgeCache,
                edgeKey,
                kvCache,
                kvKey,
                response: refreshed,
              });
            })(),
          );
          return addCacheResultHeaders(cached, "stale", "kv");
        }
      }
    }
  }

  await assertOriginReadAllowed(c);
  const response = annotateCacheMetadata(await buildResponse(), now);
  if (!isStorable(response)) {
    setCacheStatusVariable(c, "skip-store");
    return addCacheResultHeaders(response, "skip-store", "origin");
  }

  if (!edgeCache && (!kvCache || !kvKey)) {
    setCacheStatusVariable(c, "skip-store");
    return addCacheResultHeaders(response, "skip-store", "origin");
  }

  setCacheStatusVariable(c, "miss");
  await runInBackground(
    c,
    storeInAvailableCaches({
      edgeCache,
      edgeKey,
      kvCache,
      kvKey,
      response,
    }),
    {
      fallback: "await",
    },
  );

  return addCacheResultHeaders(response, "miss", "origin");
};

/**
 * 캐시 히트로 돌려주는 Response는 `buildResponse`가 만들었던 것을 그대로 저장/재생한 것이므로
 * 바디와 상태가 동일하다. 라우트 핸들러가 OpenAPI 응답 타입 검사를 잃지 않도록, 그 사실을
 * 이 경계 한 곳에서만 타입으로 표현한다.
 */
export const respondWithPublicCache = async <TResponse extends Response>(
  c: Context<HonoAppEnv>,
  buildResponse: () => Promise<TResponse>,
  options: PublicCacheOptions = {},
): Promise<TResponse> => {
  const response = await respondFromPublicCache(c, buildResponse, options);
  if (!isFreshReadRequest(c.req.raw)) {
    return response as TResponse;
  }

  // fresh 요청의 응답은 캐시에서 왔더라도 바깥(엔트리포인트 캐시)에 남기지 않는다. 그 캐시는
  // URL로만 구분해서, 비밀 없이 온 요청의 응답이 남으면 웹 서버의 재조회가 낡은 값을 받는다.
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", PUBLIC_FRESH_CACHE_CONTROL);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  }) as TResponse;
};
