import { afterEach, describe, expect, it, vi } from "vitest";

const captureRequestError = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureRequestError }));
const logError = vi.hoisted(() => vi.fn());
vi.mock("@/server/observability/logger", () => ({
  logger: { info: vi.fn(), error: logError },
}));

import { onRequestError } from "@/instrumentation";

type RequestErrorArgs = Parameters<typeof onRequestError>;

const report = (method: string, path: string, routePath: string): void => {
  const request: RequestErrorArgs[1] = { method, path, headers: {} };
  const context: RequestErrorArgs[2] = {
    routerKind: "App Router",
    routePath,
    routeType: "render",
    renderSource: "react-server-components",
    revalidateReason: undefined,
  };
  void onRequestError(new Error("boom"), request, context);
};

/** vinext 가 서버 액션 요청의 실패를 알리는 모양 */
const reportAction = (path: string, headers: Record<string, string>): void => {
  void onRequestError(
    new TypeError("boom"),
    { method: "POST", path, headers },
    {
      routerKind: "App Router",
      routePath: path,
      routeType: "action",
      renderSource: "react-server-components-payload",
      revalidateReason: undefined,
    },
  );
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("onRequestError", () => {
  // 스캐너가 없는 경로(.php, .jsp 등)로 multipart POST를 보내면 Next가 서버 액션으로
  // 파싱하다 실패한다(YONYOUNG-WEB-2·4·5·6). 사이트 결함이 아니므로 Sentry에 올리지 않는다.
  it("does not report POSTs that landed on the not-found page", () => {
    report("POST", "/app/upload.php", "/_not-found/page");
    expect(captureRequestError).not.toHaveBeenCalled();
  });

  // vinext 는 없는 경로의 routePath 로 요청 경로를 그대로 준다. 액션 헤더가 없는 multipart POST 는
  // 이 사이트의 화면이 보내지 않는다. vinext 가 스스로 한 줄을 남기므로 여기서는 남기지 않는다.
  it.each(["/app/upload.php", "/"])(
    "ignores form POSTs without an action header (%s)",
    (path) => {
      reportAction(path, {});
      expect(captureRequestError).not.toHaveBeenCalled();
      expect(logError).not.toHaveBeenCalled();
    },
  );

  it.each(["next-action", "x-rsc-action"])(
    "still reports server actions called with %s",
    (header) => {
      reportAction("/dashboard", { [header]: "action-id" });
      expect(captureRequestError).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalledTimes(1);
    },
  );

  it("still reports failures rendering the not-found page itself", () => {
    report("GET", "/missing", "/_not-found/page");
    expect(captureRequestError).toHaveBeenCalledTimes(1);
  });

  it("still reports POSTs to real routes", () => {
    report("POST", "/dashboard/stats", "/(dashboard)/dashboard/stats/page");
    expect(captureRequestError).toHaveBeenCalledTimes(1);
  });

  // OAuth 콜백·동의 화면 주소에는 code, state, 서명된 oauth_query가 실린다.
  it("logs the path without its query string", () => {
    report(
      "GET",
      "/auth/mcp-consent?client_id=abc&sig=secret-signature",
      "/(dashboard)/auth/mcp-consent/page",
    );

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0]?.[0]).toMatchObject({
      request: { path: "/auth/mcp-consent" },
    });
  });
  // 방문자 IP와 Referer 쿼리(서명된 동의 주소 등)는 로그에 남기지 않는다.
  it("logs only the headers needed to trace the request", () => {
    const context: RequestErrorArgs[2] = {
      routerKind: "App Router",
      routePath: "/(home)/page",
      routeType: "render",
      renderSource: "react-server-components",
      revalidateReason: undefined,
    };
    void onRequestError(
      new Error("boom"),
      {
        method: "GET",
        path: "/",
        headers: {
          "x-request-id": "req-1",
          "x-trace-id": "trace-1",
          "content-type": "text/html",
          "user-agent": "Mozilla/5.0",
          "x-forwarded-for": "203.0.113.7",
          "x-real-ip": "203.0.113.7",
          "cf-connecting-ip": "203.0.113.7",
          referer:
            "https://example.com/auth/mcp-consent?client_id=abc&sig=secret-signature",
          cookie: "session=secret",
          "x-anything-else": "value",
        },
      },
      context,
    );

    expect(logError.mock.calls[0]?.[0].request.headers).toEqual({
      "x-request-id": "req-1",
      "x-trace-id": "trace-1",
      "content-type": "text/html",
      "user-agent": "Mozilla/5.0",
    });
  });

  it("drops malformed correlation ids from the log", () => {
    void onRequestError(
      new Error("boom"),
      {
        method: "GET",
        path: "/",
        headers: { "x-request-id": "bad value", "x-trace-id": "t".repeat(500) },
      },
      {
        routerKind: "App Router",
        routePath: "/(home)/page",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );

    expect(logError.mock.calls[0]?.[0].request.headers).toEqual({});
  });
});
