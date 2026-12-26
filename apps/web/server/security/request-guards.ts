import { type NextRequest, NextResponse } from "next/server";
import { readCorrelationId } from "@/shared/http/correlation-id";
import { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from "@/shared/security/csrf";

export { CSRF_HEADER_NAME, CSRF_HEADER_VALUE } from "@/shared/security/csrf";
export const API_PROXY_BODY_LIMIT_BYTES = 5 * 1024 * 1024;
export const INTERNAL_EVENT_BODY_LIMIT_BYTES = 64 * 1024;
/** 본문을 다 받을 때까지 기다리는 시간. 사진은 R2로 바로 올라가므로 여기로 오는 본문은 작다. */
const REQUEST_BODY_READ_TIMEOUT_MS = 30_000;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * 프록시가 위로 본문을 넘기는 메서드. 본문 상한과 CSRF 검사를 건너뛰는 안전한 메서드(OPTIONS
 * 포함)는 본문도 넘기지 않는다 — 넘기면 상한을 거치지 않은 임의 크기 본문이 API까지 흘러간다.
 */
export const methodCarriesRequestBody = (method: string): boolean =>
  !SAFE_METHODS.has(method.toUpperCase());
const ALLOWED_SEC_FETCH_SITE_VALUES = new Set(["same-origin", "none"]);
const DEFAULT_ALLOWED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "cache-control",
  "content-type",
  "cookie",
  "if-match",
  "if-modified-since",
  "if-none-match",
  "if-unmodified-since",
  "origin",
  "pragma",
  "range",
  "referer",
  "sec-fetch-site",
  "user-agent",
  "x-request-id",
  "x-trace-id",
] as const;

const CORRELATION_HEADERS: ReadonlySet<string> = new Set(["x-request-id", "x-trace-id"]);

const createJsonErrorResponse = (
  status: number,
  message: string,
): NextResponse<{ ok: false; message: string }> => {
  return NextResponse.json(
    { ok: false, message },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
      },
    },
  );
};

const readContentLength = (request: NextRequest): number | null => {
  const rawValue = request.headers.get("content-length")?.trim();
  if (!rawValue) {
    return null;
  }

  const parsed = Number(rawValue);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const parseOrigin = (value: string): string | null => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

const readRequestOrigin = (request: NextRequest): string | null => {
  const origin = request.headers.get("origin")?.trim();
  if (origin) {
    return parseOrigin(origin);
  }

  const referer = request.headers.get("referer")?.trim();
  if (!referer) {
    return null;
  }

  return parseOrigin(referer);
};

export const resolvePublicRequestOrigin = (request: NextRequest): string | null => {
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    // In a standalone Next.js deployment behind a reverse proxy, nextUrl can expose
    // the internal listener (for example, https://localhost:3000). The configured
    // public site URL is the trusted browser-facing origin in that environment.
    return parseOrigin(configuredSiteUrl);
  }

  return request.nextUrl.origin;
};

const isInvalidPathSegment = (segment: string): boolean => {
  const trimmed = segment.trim();
  return (
    trimmed.length === 0 ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("/") ||
    trimmed.includes("\\")
  );
};

export const enforceRequestBodyLimit = async (
  request: NextRequest,
  maxBytes: number,
): Promise<NextResponse<{ ok: false; message: string }> | null> => {
  const method = request.method.toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return null;
  }

  const contentLength = readContentLength(request);
  if (contentLength !== null && contentLength > maxBytes) {
    return createJsonErrorResponse(413, "Request body is too large.");
  }

  const reader = request.clone().body?.getReader();
  if (!reader) {
    return null;
  }

  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    // 복제한 쪽과 원본을 모두 취소해야 연결이 풀린다. 기다리던 read()는 done으로 끝난다.
    void reader.cancel().catch(() => undefined);
    void request.body?.cancel().catch(() => undefined);
  }, REQUEST_BODY_READ_TIMEOUT_MS);

  let bytesRead = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (timedOut) {
        return createJsonErrorResponse(408, "Request body was not received in time.");
      }
      if (done) {
        return null;
      }

      bytesRead += value.byteLength;
      if (bytesRead > maxBytes) {
        void reader.cancel().catch(() => undefined);
        return createJsonErrorResponse(413, "Request body is too large.");
      }
    }
  } catch {
    void reader.cancel().catch(() => undefined);
    return createJsonErrorResponse(413, "Request body is too large.");
  } finally {
    clearTimeout(timeoutId);
  }
};

export const enforceSameOriginProtection = (
  request: NextRequest,
  options?: {
    requireCsrfHeader?: boolean;
  },
): NextResponse<{ ok: false; message: string }> | null => {
  const method = request.method.toUpperCase();
  if (SAFE_METHODS.has(method)) {
    return null;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && !ALLOWED_SEC_FETCH_SITE_VALUES.has(secFetchSite)) {
    return createJsonErrorResponse(
      403,
      "Cross-site state-changing requests are blocked.",
    );
  }

  const requestOrigin = readRequestOrigin(request);
  const expectedOrigin = resolvePublicRequestOrigin(request);
  if (!requestOrigin || !expectedOrigin || requestOrigin !== expectedOrigin) {
    return createJsonErrorResponse(403, "Same-origin requests are required.");
  }

  if (options?.requireCsrfHeader) {
    const csrfHeaderValue = request.headers.get(CSRF_HEADER_NAME)?.trim();
    if (csrfHeaderValue !== CSRF_HEADER_VALUE) {
      return createJsonErrorResponse(403, "Missing CSRF protection header.");
    }
  }

  return null;
};

export const normalizeProxyPath = (input: {
  pathSegments: string[];
  allowedPrefixes: readonly string[];
  blockedPrefixes?: readonly string[];
}): string | null => {
  const { pathSegments, allowedPrefixes, blockedPrefixes = [] } = input;
  if (pathSegments.length === 0) {
    return null;
  }

  const [prefix] = pathSegments;
  if (!prefix || blockedPrefixes.includes(prefix) || !allowedPrefixes.includes(prefix)) {
    return null;
  }

  if (pathSegments.some(isInvalidPathSegment)) {
    return null;
  }

  return pathSegments.map((segment) => encodeURIComponent(segment)).join("/");
};

export const buildUpstreamProxyHeaders = (
  request: NextRequest,
  options?: {
    allowedHeaders?: readonly string[];
    extraHeaders?: Record<string, string>;
  },
): Headers => {
  const headers = new Headers();
  const allowedHeaders = options?.allowedHeaders ?? DEFAULT_ALLOWED_REQUEST_HEADERS;

  for (const headerName of allowedHeaders) {
    const rawValue = request.headers.get(headerName);
    const value = CORRELATION_HEADERS.has(headerName)
      ? readCorrelationId(rawValue)
      : rawValue;
    if (value) {
      headers.set(headerName, value);
    }
  }

  for (const [key, value] of Object.entries(options?.extraHeaders ?? {})) {
    headers.set(key, value);
  }

  return headers;
};
