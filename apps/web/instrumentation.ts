import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";
import { logger } from "@/server/observability/logger";
import { readCorrelationId } from "@/shared/http/correlation-id";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  logger.info({
    event: "instrumentation.register",
  });
}

const serializeError = (error: unknown): Record<string, unknown> => {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return {
    value: error,
  };
};

// 요청 헤더를 통째로 남기면 방문자 IP와 Referer 쿼리(서명된 동의 주소 등)가 로그에 쌓인다.
// 요청을 추적하는 데 필요한 것만 남긴다.
const LOGGED_REQUEST_HEADERS = [
  "x-request-id",
  "x-trace-id",
  "content-type",
  "user-agent",
];

const pickLoggedHeaders = (
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | string[]> => {
  const picked: Record<string, string | string[]> = {};
  for (const name of LOGGED_REQUEST_HEADERS) {
    const rawValue = headers[name];
    const value =
      name.startsWith("x-") && typeof rawValue === "string"
        ? readCorrelationId(rawValue)
        : rawValue;
    if (value !== undefined) {
      picked[name] = value;
    }
  }
  return picked;
};

/**
 * 액션 헤더가 없는 multipart POST. 이 사이트의 폼은 모두 스크립트로 서버 액션을 불러 헤더가 붙으므로,
 * 이런 요청은 스캐너다. vinext는 본문을 액션으로 읽다 실패하면 주소가 있든 없든 이 모양으로 알린다.
 */
const isFormPostWithoutAction = (
  errorRequest: Parameters<Instrumentation.onRequestError>[1],
  errorContext: Parameters<Instrumentation.onRequestError>[2],
): boolean =>
  errorRequest.method === "POST" &&
  errorContext.routeType === "action" &&
  !errorRequest.headers["next-action"] &&
  !errorRequest.headers["x-rsc-action"];

export const onRequestError: Instrumentation.onRequestError = (
  error,
  errorRequest,
  errorContext,
) => {
  // 로그인 없이 얼마든지 만들 수 있는 오류다. vinext가 오류를 한 줄 남기므로 여기서 또 남기지 않는다.
  if (isFormPostWithoutAction(errorRequest, errorContext)) {
    return;
  }

  // 없는 경로로 온 POST는 스캐너다(.php, .jsp 업로드 시도 등). Next가 multipart 본문을 서버 액션으로
  // 파싱하다 던지는 오류라 사이트 결함이 아니다(YONYOUNG-WEB-2·4·5·6). 로그에는 남긴다.
  const isProbeToMissingRoute =
    errorRequest.method === "POST" && errorContext.routePath === "/_not-found/page";
  if (!isProbeToMissingRoute) {
    Sentry.captureRequestError(error, errorRequest, errorContext);
  }
  logger.error({
    event: "request.error",
    route: errorContext.routePath,
    method: errorRequest.method,
    error: serializeError(error),
    request: {
      // 쿼리에는 OAuth code·state나 서명 값이 실릴 수 있어 경로만 남긴다.
      path: errorRequest.path.split("?", 1)[0],
      headers: pickLoggedHeaders(errorRequest.headers),
      context: errorContext,
    },
  });
};
