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
  it("SDK 는 유휴 시간에 받고, 그 전에 난 오류는 바로 넘긴 뒤 SDK 에 맡긴다", async () => {
    await import("@/instrumentation-client");
    expect(initializeBrowserSentry).not.toHaveBeenCalled();

    const early = new Error("early");
    window.dispatchEvent(new ErrorEvent("error", { error: early, message: "early" }));
    expect(captureBrowserException).toHaveBeenCalledWith(early);

    // SDK 가 떠 있으면 이후 오류는 SDK 전역 핸들러 몫이다.
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("late") }));
    expect(captureBrowserException).toHaveBeenCalledOnce();

    // jsdom 에는 requestIdleCallback 이 없어 2초 타이머로 시작한다.
    await vi.advanceTimersByTimeAsync(2000);
    expect(initializeBrowserSentry).toHaveBeenCalledOnce();
  });
});
