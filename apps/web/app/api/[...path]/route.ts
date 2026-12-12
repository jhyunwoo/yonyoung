import { type NextRequest, NextResponse } from "next/server";
import { getApiBaseUrl } from "@/server/env";
import {
  API_PROXY_BODY_LIMIT_BYTES,
  buildUpstreamProxyHeaders,
  enforceRequestBodyLimit,
  enforceSameOriginProtection,
  methodCarriesRequestBody,
  normalizeProxyPath,
} from "@/server/security/request-guards";
import {
  API_PROXY_ALLOWED_PREFIXES,
  API_PROXY_BLOCKED_PREFIXES,
} from "@/server/security/api-proxy-prefixes";
import { buildClientIpHeaders } from "@/server/http/client-ip-headers";
import { PUBLIC_CACHE_FRESH_QUERY_PARAM } from "@/server/http/fresh-public-read";
import { fetchWithTimeout } from "@/server/http/fetch-with-timeout";
import {
  copyProxyResponse,
  createUpstreamErrorResponse,
} from "@/server/http/proxy-response";

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

const UPSTREAM_REQUEST_TIMEOUT_MS = 45_000;

const resolveForwardedProtocol = (request: NextRequest): "http" | "https" => {
  return request.nextUrl.protocol === "http:" ? "http" : "https";
};

const stripFreshQueryParam = (request: NextRequest): string => {
  if (!request.nextUrl.searchParams.has(PUBLIC_CACHE_FRESH_QUERY_PARAM)) {
    return request.nextUrl.search;
  }

  const params = new URLSearchParams(request.nextUrl.searchParams);
  params.delete(PUBLIC_CACHE_FRESH_QUERY_PARAM);
  const search = params.toString();
  return search ? `?${search}` : "";
};

const handle = async (
  request: NextRequest,
  context: RouteContext,
): Promise<NextResponse> => {
  const { path } = await context.params;
  const upstreamPath = normalizeProxyPath({
    pathSegments: path,
    allowedPrefixes: API_PROXY_ALLOWED_PREFIXES,
    blockedPrefixes: API_PROXY_BLOCKED_PREFIXES,
  });
  if (!upstreamPath) {
    return NextResponse.json({ ok: false, message: "Not Found" }, { status: 404 });
  }

  const csrfProtectionResponse = enforceSameOriginProtection(request, {
    requireCsrfHeader: true,
  });
  if (csrfProtectionResponse) {
    return csrfProtectionResponse;
  }

  const bodyLimitResponse = await enforceRequestBodyLimit(
    request,
    API_PROXY_BODY_LIMIT_BYTES,
  );
  if (bodyLimitResponse) {
    return bodyLimitResponse;
  }

  // `fresh=1`(공개 캐시 우회)은 웹 서버 자신의 읽기만 쓸 수 있다. 이 프록시는 모든 요청에
  // 공유 비밀(buildClientIpHeaders)을 붙이므로, 브라우저가 보낸 `fresh`를 그대로 넘기면 API의
  // 비밀 확인이 무력해져 누구나 요청마다 D1을 읽게 만들 수 있다.
  const upstreamUrl = `${getApiBaseUrl()}/api/${upstreamPath}${stripFreshQueryParam(request)}`;
  const hasRequestBody = methodCarriesRequestBody(request.method);
  const requestBody = hasRequestBody ? request.body : undefined;

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetchWithTimeout(
      upstreamUrl,
      {
        method: request.method,
        headers: buildUpstreamProxyHeaders(request, {
          extraHeaders: {
            "x-forwarded-host": request.nextUrl.host,
            "x-forwarded-proto": resolveForwardedProtocol(request),
            ...buildClientIpHeaders(request),
          },
        }),
        body: requestBody,
        ...(requestBody ? { duplex: "half" as const } : {}),
        cache: "no-store",
        redirect: "manual",
        signal: request.signal,
      },
      UPSTREAM_REQUEST_TIMEOUT_MS,
    );
  } catch (error) {
    return createUpstreamErrorResponse(error, "Upstream API");
  }

  return copyProxyResponse(upstreamResponse);
};

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
