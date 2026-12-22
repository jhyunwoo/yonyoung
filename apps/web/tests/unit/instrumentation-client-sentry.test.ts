// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let sentryReady = false;
const captureBrowserException = vi.fn(() => {
  sentryReady = true;
  return Promise.resolve();
});
const initializeBrowserSentry = vi.fn(() => Promise.resolve(null));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(null))),
  );
  vi.doMock("@/shared/observability/sentry-client", () => ({
    captureBrowserException,
    initializeBrowserSentry,
    isBrowserSentryReady: () => sentryReady,
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock("@/shared/observability/sentry-client");
});

describe("client instrumentation Sentry 시작", () => {
  it("SDK 는 오류가 났을 때만 받고, 그 뒤 오류는 SDK 에 맡긴다", async () => {
    await import("@/instrumentation-client");
    expect(initializeBrowserSentry).not.toHaveBeenCalled();

    const early = new Error("early");
    window.dispatchEvent(new ErrorEvent("error", { error: early, message: "early" }));
    expect(captureBrowserException).toHaveBeenCalledWith(early);

    // SDK 가 떠 있으면 이후 오류는 SDK 전역 핸들러 몫이다.
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("late") }));
    expect(captureBrowserException).toHaveBeenCalledOnce();

    // 오류가 없으면 시간이 지나도 SDK 를 받지 않는다.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(initializeBrowserSentry).not.toHaveBeenCalled();
  });
});
