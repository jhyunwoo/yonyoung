import { type OpenAPIHono } from "@hono/zod-openapi";
import type { MiddlewareHandler } from "hono";
import { createAuth } from "../../platform/auth/better-auth";
import { dropNonPrintableCookieNames } from "../../platform/auth/cookie-names";
import { resolveDocsEnabled } from "../../shared/env/runtime-env";
import { resolveTrustedClientIp } from "../../shared/http/client-ip";
import { forbidden, notFound } from "../../shared/http/response";
import { resolveD1Database } from "../../platform/db/client";
import type { HonoAppEnv } from "../../shared/env/bindings";

type App = OpenAPIHono<HonoAppEnv>;

const FORWARDED_SEC_FETCH_MODE_HEADER = "x-forwarded-sec-fetch-mode";

/**
 * 웹 프록시(apps/web/app/api/auth/[...path]/route.ts)는 Node fetch로 호출해 sec-fetch-mode가 항상 cors다.
 * Better Auth는 이 값으로 302와 JSON 응답을 고르므로, 프록시가 넘긴 브라우저 원래 값으로 되돌린다.
 */
const restoreSecFetchMode = (request: Request): Request => {
  const forwarded = request.headers.get(FORWARDED_SEC_FETCH_MODE_HEADER);
  if (!forwarded) {
    return request;
  }

  const headers = new Headers(request.headers);
  headers.set("sec-fetch-mode", forwarded);
  headers.delete(FORWARDED_SEC_FETCH_MODE_HEADER);
  return new Request(request, { headers });
};

// Better Auth는 이름 앞뒤의 공백을 잘라 내고, 쪼갠 쿠키의 번호(`.0`)는 느슨하게 읽는다.
const SESSION_CACHE_COOKIE_PATTERN =
  /^\s*(?:__Host-)?better-auth\.session_data[^=]*=/;

/**
 * 세션 캐시 쿠키(서명 쿠키, 5분)는 로그아웃한 뒤에도 남은 시간 동안 통한다. 쓰기와 OAuth 인가에서는
 * 이 쿠키를 빼서 Better Auth가 D1의 세션으로 다시 확인하게 한다(getActorFromSession과 같은 규칙).
 */
const requireStoredSession = (request: Request): Request => {
  const cookie = request.headers.get("cookie");
  const isRead =
    request.method === "GET" &&
    new URL(request.url).pathname !== "/api/auth/oauth2/authorize";
  if (!cookie || isRead) {
    return request;
  }

  const headers = new Headers(request.headers);
  headers.set(
    "cookie",
    cookie
      .split(";")
      .filter((pair) => !SESSION_CACHE_COOKIE_PATTERN.test(pair))
      .map((pair) => pair.trim())
      .join("; "),
  );
  return new Request(request, { headers });
};

// 브라우저가 붙이는 값이라 페이지가 바꿀 수 없다. 서버끼리 부르는 요청에는 헤더가 없다.
const CROSS_ORIGIN_FETCH_SITES = new Set(["cross-site", "same-site"]);

/**
 * 로그인 없이 D1에 쓰는 인증 경로의 방문자별 횟수 제한. 바인딩이 없는 환경(로컬·테스트)과
 * 한도 조회 실패는 통과시킨다 — 여기서 막히면 로그인·MCP 연결 자체가 불가능해진다.
 *
 * 다른 사이트의 페이지가 보낸 요청은 한도를 쓰기 전에 거절한다. 그러지 않으면 악성 페이지가 방문자의
 * 브라우저로 요청을 보내 그 방문자의 로그인을 막을 수 있다. 웹은 이 경로를 같은 출처로만 부른다.
 */
const limitByClientIp =
  (
    readLimiter: (env: HonoAppEnv["Bindings"]) => RateLimit | undefined,
    keyPrefix: string,
    description: string,
  ): MiddlewareHandler<HonoAppEnv> =>
  async (c, next) => {
    if (CROSS_ORIGIN_FETCH_SITES.has(c.req.header("sec-fetch-site") ?? "")) {
      return forbidden(c, "교차 출처 요청은 허용되지 않습니다.");
    }
    const limiter = readLimiter(c.env);
    if (limiter) {
      let allowed: boolean;
      try {
        const result = await limiter.limit({
          key: `${keyPrefix}:${resolveTrustedClientIp(c)}`,
        });
        allowed = result.success;
      } catch {
        allowed = true;
      }
      if (!allowed) {
        return c.json(
          {
            error: "too_many_requests",
            error_description: description,
            message: description,
          },
          429,
          { "Retry-After": "60", "Cache-Control": "no-store" },
        );
      }
    }
    await next();
  };

// Better Auth와 OAuth 플러그인이 오류 화면에 보내는 코드는 영문자와 밑줄뿐이고, 가장 긴 것이
// account_already_linked_to_different_user(40자)다.
const ERROR_CODE_PATTERN = /^(?=.{1,40}$)[A-Za-z]+(?:_[A-Za-z]+)*$/;

export function registerAuthRoutes(app: App) {
  // 런타임은 요청 URL을 정규화하지 않고 넘긴다. Hono는 그 경로 그대로 라우팅하지만 Better Auth는
  // `..`를 접은 경로로 라우팅한다. 그래서 `/api/auth/x/../sign-in/social` 같은 요청은 아래의
  // 경로별 보호(문서 스위치·횟수 제한)를 지나치고도 Better Auth에서는 정상 경로로 처리된다.
  app.all("/api/auth/*", async (c, next) => {
    if (new URL(c.req.url).pathname !== c.req.path) {
      return notFound(c);
    }
    await next();
  });

  // openAPI 플러그인의 disableDefaultReference는 HTML 문서만 끈다. 스키마 JSON은 다른 문서
  // 라우트와 같은 스위치를 따른다(문서 빌더는 auth.handler를 직접 불러 이 라우트를 거치지 않는다).
  app.get("/api/auth/open-api/*", async (c, next) => {
    if (!resolveDocsEnabled(c.env)) {
      return notFound(c);
    }
    await next();
  });

  // 동적 클라이언트 등록(DCR)은 로그인 없이 D1에 행을 만든다. 등록은 사용자가 새 MCP
  // 클라이언트를 연결할 때 한 번뿐이라 낮은 한도로도 충분하다.
  app.post(
    "/api/auth/oauth2/register",
    limitByClientIp(
      (env) => env.OAUTH_REGISTER_RATE_LIMITER,
      "oauth-register",
      "클라이언트 등록 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    ),
  );

  // 로그인 시작도 로그인 없이 D1(verification)에 행을 만든다. Better Auth 내장 한도는
  // Workers에서 NODE_ENV를 읽지 못해 꺼져 있고, 켜더라도 isolate 메모리 기준이라 쓸 수 없다.
  //
  // PROXY_CLIENT_IP_SECRET이 있을 때만 적용한다. 없으면 웹 BFF를 거친 모든 로그인이 웹 서버 IP
  // 하나로 보여, 한도를 걸면 누구든 분당 30번 요청으로 전원의 로그인을 막을 수 있다.
  app.post(
    "/api/auth/sign-in/*",
    limitByClientIp(
      (env) =>
        env.PROXY_CLIENT_IP_SECRET?.trim()
          ? env.AUTH_SIGN_IN_RATE_LIMITER
          : undefined,
      "auth-sign-in",
      "로그인 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    ),
  );

  // 리프레시 토큰은 갱신할 때마다 D1에 행이 하나 늘어난다. 정상 클라이언트는 한 시간에 한 번 갱신한다.
  // claude.ai는 여러 사람의 갱신을 같은 서버 IP로 보내므로 한도를 넉넉히 둔다.
  // PROXY_CLIENT_IP_SECRET이 있을 때만 적용하는 이유는 로그인 시작과 같다.
  app.post(
    "/api/auth/oauth2/token",
    limitByClientIp(
      (env) =>
        env.PROXY_CLIENT_IP_SECRET?.trim()
          ? env.OAUTH_TOKEN_RATE_LIMITER
          : undefined,
      "oauth-token",
      "토큰 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    ),
  );

  // Better Auth의 오류 화면은 error와 error_description을 그대로 보여준다. 공식 도메인에서 누구나 정한
  // 문구가 보이지 않게 오류 코드 하나만 남기고, 코드처럼 생기지 않은 값은 바꾼다.
  app.get("/api/auth/error", async (c, next) => {
    const url = new URL(c.req.url);
    const code = url.searchParams.get("error") ?? "";
    const shown = `?error=${ERROR_CODE_PATTERN.test(code) ? code : "unknown_error"}`;
    if (url.search === "" || url.search === shown) {
      await next();
      return;
    }
    return c.redirect(`${url.pathname}${shown}`);
  });

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const requestOrigin = new URL(c.req.url).origin;
    const auth = createAuth(resolveD1Database(c.env), {
      ...c.env,
      BETTER_AUTH_URL: requestOrigin,
    });
    const request = new Request(c.req.raw, {
      headers: dropNonPrintableCookieNames(c.req.raw.headers),
    });
    return auth.handler(requireStoredSession(restoreSecFetchMode(request)));
  });
}
