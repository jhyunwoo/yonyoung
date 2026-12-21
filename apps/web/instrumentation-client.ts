import {
  captureBrowserException,
  isBrowserSentryReady,
} from "@/shared/observability/sentry-client";
import { shouldSample } from "@/shared/observability/sampling";

/*
  Sentry SDK 청크(전송 약 165KB)는 오류가 처음 났을 때만 받는다. 예전에는 load 뒤 유휴 시간에
  모든 방문자가 받았는데, 모바일에서 대역폭과 메인 스레드를 쓰고 세션 전송 요청도 하나 더
  나갔다. 오류는 빠지지 않는다: 전역 오류·거부는 아래 captureBeforeSentryStarts 가, 오류 화면은
  captureBrowserException 이 SDK 를 받아 넘기고, 그 뒤 오류는 SDK 전역 핸들러가 받는다.
  잃는 것은 오류 없는 방문의 세션(릴리스 상태) 집계와 첫 오류 전 브레드크럼이다.
*/

/*
  SDK 가 뜨기 전 오류는 SDK 전역 핸들러가 보지 못하고, beacon 은 20% 만 샘플링한다(PR #20 리뷰).
  그래서 그 구간의 오류는 직접 넘긴다. 넘기는 순간 SDK 가 초기화되므로 이후 오류는 SDK 가 받는다.
  오류 화면이 먼저 초기화한 경우도 있어 준비 여부는 공용 클라이언트에 묻는다(PR #20 리뷰).
*/
const captureBeforeSentryStarts = (error: unknown): void => {
  if (isBrowserSentryReady()) {
    return;
  }

  void captureBrowserException(error);
};

type ClientErrorPayload = {
  event: "client.error" | "client.unhandledrejection" | "router.transition.start";
  path: string;
  message?: string;
  stack?: string;
  metadata?: Record<string, unknown>;
  sampledAt: number;
};

const ENDPOINT = "/api/internal/client-error";
const SAMPLE_RATE = 0.2;
const FLAG_KEY = "__yy_client_instrumentation_registered";

const report = (payload: ClientErrorPayload): void => {
  if (
    !shouldSample(
      SAMPLE_RATE,
      `${payload.event}:${payload.path}:${payload.message ?? ""}`,
    )
  ) {
    return;
  }

  const body = JSON.stringify(payload);
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    navigator.sendBeacon(
      ENDPOINT,
      new Blob([body], { type: "application/json; charset=UTF-8" }),
    );
    return;
  }

  void fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body,
    keepalive: true,
  });
};

const getPath = (): string => {
  if (typeof window === "undefined") {
    return "";
  }

  return `${window.location.pathname}${window.location.search}`;
};

const toMessage = (value: unknown): string => {
  if (value instanceof Error) {
    return value.message;
  }

  if (typeof value === "string") {
    return value;
  }

  return "Unknown client error";
};

const toStack = (value: unknown): string | undefined => {
  if (value instanceof Error && typeof value.stack === "string") {
    return value.stack;
  }

  return undefined;
};

const registerGlobalClientErrorHandlers = (): void => {
  if (typeof window === "undefined") {
    return;
  }

  const globalWindow = window as Window & { [FLAG_KEY]?: boolean };
  if (globalWindow[FLAG_KEY]) {
    return;
  }

  globalWindow[FLAG_KEY] = true;

  window.addEventListener("error", (event) => {
    captureBeforeSentryStarts(event.error ?? event.message);
    report({
      event: "client.error",
      path: getPath(),
      message: event.message || toMessage(event.error),
      stack: toStack(event.error),
      metadata: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
      },
      sampledAt: Date.now(),
    });
  });

  window.addEventListener("unhandledrejection", (event) => {
    captureBeforeSentryStarts(event.reason);
    report({
      event: "client.unhandledrejection",
      path: getPath(),
      message: toMessage(event.reason),
      stack: toStack(event.reason),
      sampledAt: Date.now(),
    });
  });
};

registerGlobalClientErrorHandlers();

export const onRouterTransitionStart = (
  url: string,
  navigationType: "push" | "replace" | "traverse",
): void => {
  report({
    event: "router.transition.start",
    path: getPath(),
    metadata: {
      url,
      navigationType,
    },
    sampledAt: Date.now(),
  });
};
