import { describe, expect, it, vi, beforeEach } from "vitest";
import { OpenAPIHono } from "@hono/zod-openapi";
import { registerAuthRoutes } from "../features/auth/auth.routes";
import type { HonoAppEnv } from "../shared/env/bindings";

vi.mock("../platform/auth/better-auth", () => ({
  createAuth: vi.fn(),
}));

import { createAuth } from "../platform/auth/better-auth";

describe("auth routes", () => {
  const mockCreateAuth = vi.mocked(createAuth);
  const bindings = { db: {} as D1Database } as HonoAppEnv["Bindings"];

  beforeEach(() => {
    mockCreateAuth.mockReset();
  });

  it("/api/auth/* GET 요청은 Better Auth handler에 위임한다", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);

    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const response = await app.request("/api/auth/get-session", {
      method: "GET",
    }, bindings);

    expect(response.status).toBe(200);
    expect(mockCreateAuth).toHaveBeenCalledTimes(1);
    expect(mockCreateAuth).toHaveBeenCalledWith(bindings.db, {
      ...bindings,
      BETTER_AUTH_URL: "http://localhost",
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("/api/auth/* POST 요청은 Better Auth handler에 위임한다", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);

    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const response = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: "tester@example.com", password: "secret" }),
    }, bindings);

    expect(response.status).toBe(200);
    expect(mockCreateAuth).toHaveBeenCalledTimes(1);
    expect(mockCreateAuth).toHaveBeenCalledWith(bindings.db, {
      ...bindings,
      BETTER_AUTH_URL: "http://localhost",
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  describe("OAuth 클라이언트 등록 횟수 제한", () => {
    const register = (
      app: OpenAPIHono<HonoAppEnv>,
      env: HonoAppEnv["Bindings"],
    ) =>
      app.request(
        "/api/auth/oauth2/register",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": "203.0.113.7",
          },
          body: JSON.stringify({ redirect_uris: ["https://claude.ai/cb"] }),
        },
        env,
      );

    it("한도를 넘으면 429로 막고 Better Auth를 부르지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const limit = vi.fn(async () => ({ success: false }));
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await register(app, {
        ...bindings,
        OAUTH_REGISTER_RATE_LIMITER: { limit } as unknown as RateLimit,
      });

      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("60");
      expect(limit).toHaveBeenCalledWith({
        key: "oauth-register:203.0.113.7",
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it("한도 안이면 Better Auth에 위임한다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await register(app, {
        ...bindings,
        OAUTH_REGISTER_RATE_LIMITER: {
          limit: async () => ({ success: true }),
        } as unknown as RateLimit,
      });

      expect(response.status).toBe(200);
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it("바인딩이 없거나 한도 조회가 실패하면 등록을 막지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      expect((await register(app, bindings)).status).toBe(200);
      expect(
        (
          await register(app, {
            ...bindings,
            OAUTH_REGISTER_RATE_LIMITER: {
              limit: async () => {
                throw new Error("limiter unavailable");
              },
            } as unknown as RateLimit,
          })
        ).status,
      ).toBe(200);
      expect(handler).toHaveBeenCalledTimes(2);
    });
  });

  describe("로그인 시작 횟수 제한", () => {
    const signIn = (
      app: OpenAPIHono<HonoAppEnv>,
      env: HonoAppEnv["Bindings"],
    ) =>
      app.request(
        "/api/auth/sign-in/social",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "cf-connecting-ip": "203.0.113.7",
          },
          body: JSON.stringify({ provider: "google" }),
        },
        env,
      );

    it("한도를 넘으면 429로 막고 Better Auth를 부르지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const limit = vi.fn(async () => ({ success: false }));
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await signIn(app, {
        ...bindings,
        PROXY_CLIENT_IP_SECRET: "shared-secret-for-client-ip",
        AUTH_SIGN_IN_RATE_LIMITER: { limit } as unknown as RateLimit,
      });

      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("60");
      expect(limit).toHaveBeenCalledWith({ key: "auth-sign-in:203.0.113.7" });
      expect(handler).not.toHaveBeenCalled();
    });

    it("한도 안이거나 바인딩이 없거나 한도 조회가 실패하면 로그인을 막지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      expect((await signIn(app, bindings)).status).toBe(200);
      for (const limit of [
        async () => ({ success: true }),
        async () => {
          throw new Error("limiter unavailable");
        },
      ]) {
        const response = await signIn(app, {
          ...bindings,
          PROXY_CLIENT_IP_SECRET: "shared-secret-for-client-ip",
          AUTH_SIGN_IN_RATE_LIMITER: { limit } as unknown as RateLimit,
        });
        expect(response.status).toBe(200);
      }
      expect(handler).toHaveBeenCalledTimes(3);
    });

    // 웹 BFF가 방문자 IP를 넘기지 못하면 웹을 거친 모든 로그인이 웹 서버 IP 하나로 보인다.
    // 그 상태에서 한도를 걸면 누구든 분당 30번 요청으로 전원의 로그인을 막을 수 있다.
    it("방문자를 구분할 수 없는 구성에서는 한도를 적용하지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const limit = vi.fn(async () => ({ success: false }));
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await signIn(app, {
        ...bindings,
        AUTH_SIGN_IN_RATE_LIMITER: { limit } as unknown as RateLimit,
      });

      expect(response.status).toBe(200);
      expect(limit).not.toHaveBeenCalled();
    });
  });

  describe("OAuth 토큰 발급 횟수 제한", () => {
    const requestToken = (
      app: OpenAPIHono<HonoAppEnv>,
      env: HonoAppEnv["Bindings"],
    ) =>
      app.request(
        "/api/auth/oauth2/token",
        {
          method: "POST",
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "cf-connecting-ip": "203.0.113.7",
          },
          body: "grant_type=refresh_token",
        },
        env,
      );

    it("한도를 넘으면 429로 막고 Better Auth를 부르지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const limit = vi.fn(async () => ({ success: false }));
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await requestToken(app, {
        ...bindings,
        PROXY_CLIENT_IP_SECRET: "shared-secret-for-client-ip",
        OAUTH_TOKEN_RATE_LIMITER: { limit } as unknown as RateLimit,
      });

      expect(response.status).toBe(429);
      expect(limit).toHaveBeenCalledWith({ key: "oauth-token:203.0.113.7" });
      expect(handler).not.toHaveBeenCalled();
    });

    // 로그인 시작과 같은 이유다. 한 사람이 전원의 MCP 연결 갱신을 막을 수 있으면 안 된다.
    it("방문자를 구분할 수 없는 구성에서는 한도를 적용하지 않는다", async () => {
      const handler = vi.fn(async () => new Response("ok", { status: 200 }));
      mockCreateAuth.mockReturnValue({ handler } as never);
      const limit = vi.fn(async () => ({ success: false }));
      const app = new OpenAPIHono<HonoAppEnv>();
      registerAuthRoutes(app);

      const response = await requestToken(app, {
        ...bindings,
        OAUTH_TOKEN_RATE_LIMITER: { limit } as unknown as RateLimit,
      });

      expect(response.status).toBe(200);
      expect(limit).not.toHaveBeenCalled();
    });
  });

  // 악성 페이지가 방문자의 브라우저로 요청을 보내면 방문자 IP의 한도가 닳아 그 사람의 로그인이 막힌다.
  it.each([
    ["/api/auth/sign-in/social", "cross-site", 403],
    ["/api/auth/oauth2/register", "cross-site", 403],
    ["/api/auth/oauth2/token", "cross-site", 403],
    ["/api/auth/sign-in/social", "same-site", 403],
    ["/api/auth/sign-in/social", "same-origin", 200],
    ["/api/auth/oauth2/register", undefined, 200],
  ])("%s 에 sec-fetch-site 가 %s 이면 %i", async (path, site, status) => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const limit = vi.fn(async () => ({ success: true }));
    const limiter = { limit } as unknown as RateLimit;
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const response = await app.request(
      path,
      {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.7",
          ...(site ? { "sec-fetch-site": site } : {}),
        },
      },
      {
        ...bindings,
        PROXY_CLIENT_IP_SECRET: "shared-secret-for-client-ip",
        AUTH_SIGN_IN_RATE_LIMITER: limiter,
        OAUTH_REGISTER_RATE_LIMITER: limiter,
        OAUTH_TOKEN_RATE_LIMITER: limiter,
      },
    );

    expect(response.status).toBe(status);
    expect(limit).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
    expect(handler).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it("오류 화면은 요청이 정한 설명 문구를 보여주지 않는다", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const response = await app.request(
      "/api/auth/error?error=invalid_client&error_description=Call%20010-0000-0000",
      {},
      bindings,
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "/api/auth/error?error=invalid_client",
    );
    expect(handler).not.toHaveBeenCalled();

    const shown = await app.request(
      "/api/auth/error?error=invalid_client",
      {},
      bindings,
    );
    expect(shown.status).toBe(200);
  });

  // Better Auth는 오류 코드도 글자만 가려 그대로 보여준다. 실제 코드는 영문자와 밑줄로 된 짧은 낱말이다.
  it.each([
    ["error=YOUR-ACCOUNT-IS-LOCKED", "unknown_error"],
    ["error=call_010_0000_0000", "unknown_error"],
    [`error=${"a".repeat(41)}`, "unknown_error"],
    ["error_description=only", "unknown_error"],
    ["error=state_mismatch&extra=text", "state_mismatch"],
  ])("오류 화면 주소 %s 는 코드 %s 만 남긴다", async (query, code) => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const response = await app.request(
      `/api/auth/error?${query}`,
      {},
      bindings,
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `/api/auth/error?error=${code}`,
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    "",
    "?error=unknown_error",
    "?error=unsupported_prompt_select_account",
    "?error=FAILED_TO_CREATE_USER",
  ])("오류 화면 주소 %j 는 그대로 보여준다", async (query) => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    expect(
      (await app.request(`/api/auth/error${query}`, {}, bindings)).status,
    ).toBe(200);
  });

  // 런타임은 요청 URL을 정규화하지 않고 넘긴다. Hono는 그 경로 그대로 라우팅하지만
  // Better Auth는 `..`를 접은 경로로 라우팅하므로, 정규화되지 않은 경로는 경로별 보호를 건너뛴다.
  it("정규화되지 않은 경로는 Better Auth에 넘기지 않는다", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    for (const path of [
      "/api/auth/x/../sign-in/social",
      "/api/auth/x/%2e%2e/sign-in/social",
      "/api/auth/./oauth2/register",
      "/api/auth/oauth2/x/../register",
      "/api/auth/x/../open-api/generate-schema",
    ]) {
      // Request 생성자는 경로를 정규화하므로, 런타임이 넘기는 원본 URL을 그대로 흉내 낸다.
      const rawRequest = {
        url: `https://api.example.test${path}`,
        method: "POST",
        headers: new Headers({ "content-type": "application/json" }),
      } as unknown as Request;

      const response = await app.fetch(rawRequest, bindings);
      expect(response.status, path).toBe(404);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("문서가 꺼져 있으면 인증 OpenAPI 스키마를 내보내지 않는다", async () => {
    const handler = vi.fn(async () => new Response("{}", { status: 200 }));
    mockCreateAuth.mockReturnValue({ handler } as never);

    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    const hidden = await app.request(
      "/api/auth/open-api/generate-schema",
      { method: "GET" },
      { ...bindings, DOCS_ENABLED: "false" },
    );
    expect(hidden.status).toBe(404);
    expect(handler).not.toHaveBeenCalled();

    const shown = await app.request(
      "/api/auth/open-api/generate-schema",
      { method: "GET" },
      { ...bindings, DOCS_ENABLED: "true" },
    );
    expect(shown.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("웹 프록시가 넘긴 sec-fetch-mode를 복원해 Better Auth에 넘긴다", async () => {
    const handler = vi.fn(async (_request: Request) => new Response(null, { status: 302 }));
    mockCreateAuth.mockReturnValue({ handler } as never);

    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    await app.request("/api/auth/oauth2/authorize", {
      method: "GET",
      headers: {
        // Node fetch로 보낸 프록시 요청은 sec-fetch-mode가 항상 cors다.
        "sec-fetch-mode": "cors",
        "x-forwarded-sec-fetch-mode": "navigate",
      },
    }, bindings);

    const forwarded = handler.mock.calls[0]![0];
    expect(forwarded.headers.get("sec-fetch-mode")).toBe("navigate");
    expect(forwarded.headers.has("x-forwarded-sec-fetch-mode")).toBe(false);
  });

  // 세션 캐시 쿠키는 로그아웃 뒤에도 최대 5분 유효하다. 쓰기와 인가는 D1의 세션으로 다시 확인한다.
  it.each([
    ["POST", "/api/auth/oauth2/consent", false],
    ["GET", "/api/auth/oauth2/authorize", false],
    ["GET", "/api/auth/get-session", true],
  ])("%s %s 요청에 세션 캐시 쿠키를 넘기는지: %s", async (method, path, kept) => {
    const handler = vi.fn(async (_request: Request) => new Response("ok"));
    mockCreateAuth.mockReturnValue({ handler } as never);
    const app = new OpenAPIHono<HonoAppEnv>();
    registerAuthRoutes(app);

    await app.request(
      path,
      {
        method,
        headers: {
          cookie:
            "__Host-better-auth.session_token=t; __Host-better-auth.session_data=d; better-auth.session_data.0=e; __Host-better-auth.session_data =f;\tbetter-auth.session_data\t=g; better-auth.session_data.0x=h; theme=dark",
        },
        ...(method === "POST" ? { body: "{}" } : {}),
      },
      bindings,
    );

    const forwarded = handler.mock.calls[0]![0];
    expect(forwarded.headers.get("cookie")).toBe(
      kept
        ? "__Host-better-auth.session_token=t; __Host-better-auth.session_data=d; better-auth.session_data.0=e; __Host-better-auth.session_data =f;\tbetter-auth.session_data\t=g; better-auth.session_data.0x=h; theme=dark"
        : "__Host-better-auth.session_token=t; theme=dark",
    );
    if (method === "POST") {
      expect(await forwarded.text()).toBe("{}");
    }
  });
});
