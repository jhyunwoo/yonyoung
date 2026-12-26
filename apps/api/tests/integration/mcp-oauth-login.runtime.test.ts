import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createAuthWithEnv } from "../../src/platform/auth/better-auth";
import { createD1McpConnectionStore } from "../../src/platform/auth/mcp-connection-store";
import { purgeStaleOAuthRows } from "../../src/platform/auth/oauth-cleanup";

const WEB_ORIGIN = "https://web.example.test";
const CLIENT_REDIRECT_URI = "https://claude.ai/api/mcp/auth_callback";
const SECRET = "test-secret-that-is-at-least-32-characters-long";
const db = env.db as D1Database;

// 플러그인 init이 oauth_resource를 읽으므로 마이그레이션 뒤에 만든다.
const createTestAuth = () =>
  createAuthWithEnv(db, {
    baseURL: WEB_ORIGIN,
    secret: SECRET,
    trustedOrigins: [WEB_ORIGIN],
    googleClientId: "google-id",
    googleClientSecret: "google-secret",
    emailAndPasswordEnabled: false,
    mcpResourceUrl: "https://api.example.test/mcp",
    mcpIssuer: `${WEB_ORIGIN}/api/auth`,
  });
let auth: ReturnType<typeof createTestAuth>;

const base64Url = (value: object) =>
  btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Google 제공자는 id_token을 서명 검증 없이 디코드해 사용자 정보를 읽는다.
const fakeGoogleIdToken = [
  base64Url({ alg: "RS256", typ: "JWT" }),
  base64Url({
    iss: "https://accounts.google.com",
    aud: "google-id",
    sub: "google-sub-1",
    email: "member@example.test",
    email_verified: true,
    name: "Member",
  }),
  "signature",
].join(".");

// 웹 BFF(/api/auth 프록시)를 거친 브라우저 이동. auth.routes.ts가 sec-fetch-mode를 navigate로 복원한 뒤다.
const BROWSER_NAVIGATION_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "sec-fetch-mode": "navigate",
};

const cookieJar = new Map<string, string>();
const setCookieHeaders: string[] = [];
const storeCookies = (response: Response) => {
  for (const header of response.headers.getSetCookie()) {
    setCookieHeaders.push(header);
    const [pair] = header.split(";");
    const separator = pair.indexOf("=");
    cookieJar.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
};
const cookieHeader = () =>
  [...cookieJar].map(([name, value]) => `${name}=${value}`).join("; ");

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
  auth = createTestAuth();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MCP 클라이언트 등록", () => {
  // 서명 키로 인증하는 클라이언트는 토큰 요청마다 D1에 행을 남긴다. 등록이 열려 있어 누구나 쓸 수 있다.
  // 등록 스키마는 값의 앞뒤 공백을 잘라 내므로 공백을 붙인 값도 같은 방식이다.
  it.each(["private_key_jwt", "private_key_jwt ", "\tprivate_key_jwt"])(
    "%j 클라이언트는 등록할 수 없고 지원 목록에도 없다", async (method) => {
    const { publicKey } = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const jwk = (await crypto.subtle.exportKey("jwk", publicKey)) as JsonWebKey;

    const registration = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [CLIENT_REDIRECT_URI],
          token_endpoint_auth_method: method,
          jwks: { keys: [{ ...jwk, kid: "k1", alg: "ES256", use: "sig" }] },
        }),
      }),
    );
    expect(registration.status).toBe(400);
    expect(await registration.json()).toMatchObject({
      error: "invalid_client_metadata",
    });

    const metadata = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/.well-known/openid-configuration`),
    );
    expect(await metadata.json()).toMatchObject({
      token_endpoint_auth_methods_supported: [
        "none",
        "client_secret_basic",
        "client_secret_post",
      ],
    });
  });

  it.each(["none", "client_secret_basic", "client_secret_post"])(
    "%s 클라이언트는 등록할 수 있다",
    async (method) => {
      const registration = await auth.handler(
        new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            client_name: "Claude",
            redirect_uris: [CLIENT_REDIRECT_URI],
            token_endpoint_auth_method: method,
          }),
        }),
      );
      expect(registration.status).toBeLessThan(300);
      expect(await registration.json()).toMatchObject({
        token_endpoint_auth_method: method,
      });
    },
  );
});

describe("MCP 클라이언트 등록 항목", () => {
  const register = (metadata: object) =>
    auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [CLIENT_REDIRECT_URI],
          token_endpoint_auth_method: "none",
          ...metadata,
        }),
      }),
    );

  // backchannel_logout_uri를 저장하면 로그아웃할 때 API Worker가 그 주소로 요청을 보낸다.
  it("연결에 쓰지 않는 항목은 저장하지 않는다", async () => {
    const registration = await register({
      scope: "openid mcp",
      backchannel_logout_uri: "https://evil.example/logout",
      backchannel_logout_session_required: true,
      post_logout_redirect_uris: ["https://evil.example/bye"],
      contacts: ["padding"],
      software_statement: "padding",
    });
    expect(registration.status).toBe(201);
    const { client_id: clientId } = (await registration.json()) as { client_id: string };

    const row = await db
      .prepare("SELECT * FROM oauth_client WHERE client_id = ?")
      .bind(clientId)
      .first();
    expect(row).toMatchObject({
      name: "Claude",
      redirect_uris: JSON.stringify([CLIENT_REDIRECT_URI]),
      backchannel_logout_uri: null,
      backchannel_logout_session_required: null,
      post_logout_redirect_uris: null,
      contacts: null,
      software_statement: null,
    });
  });

  it("저장할 항목이 4KB를 넘으면 받지 않는다", async () => {
    const registration = await register({ client_name: "x".repeat(4096) });
    expect(registration.status).toBe(400);
    expect(await registration.json()).toMatchObject({ error: "invalid_client_metadata" });
  });

  it("크기는 글자 수가 아니라 저장할 바이트로 잰다", async () => {
    // 한글 한 글자는 UTF-8로 3바이트다.
    expect((await register({ client_name: "가".repeat(1500) })).status).toBe(400);
    expect((await register({ client_name: "가".repeat(1000) })).status).toBe(201);
  });

  it.each(['"text"', "[]", "[1]", "1", "null"])(
    "본문이 객체가 아닌 JSON %s 이면 400으로 거절한다",
    async (body) => {
      const registration = await auth.handler(
        new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
        }),
      );
      expect(registration.status).toBe(400);
    },
  );
});

describe("MCP 연결 동의", () => {
  const CODE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

  const signIn = async (name: string, role: string) => {
    const { internalAdapter } = await auth.$context;
    const user = await internalAdapter.createUser(
      { name, email: `${name}@example.test`, emailVerified: true },
      { method: "email-password" },
    );
    await db.prepare("UPDATE user SET role = ? WHERE id = ?").bind(role, user.id).run();
    const { token } = await internalAdapter.createSession(user.id);
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
    const encoded = btoa(String.fromCharCode(...new Uint8Array(signature)));
    return {
      userId: user.id,
      cookie: `__Host-better-auth.session_token=${encodeURIComponent(`${token}.${encoded}`)}`,
    };
  };

  const authorize = async (cookie: string, clientId: string) => {
    const authorizeUrl = new URL(`${WEB_ORIGIN}/api/auth/oauth2/authorize`);
    authorizeUrl.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLIENT_REDIRECT_URI,
      scope: "openid mcp offline_access",
      state: "client-state",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      resource: "https://api.example.test/mcp",
    }).toString();
    const response = await auth.handler(
      new Request(authorizeUrl, { headers: { ...BROWSER_NAVIGATION_HEADERS, cookie } }),
    );
    return new URL(response.headers.get("location")!, WEB_ORIGIN);
  };

  /** 클라이언트를 등록하고 인가를 시작해, 동의 화면이 받는 서명된 쿼리를 돌려준다. */
  const startAuthorization = async (cookie: string) => {
    const registration = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [CLIENT_REDIRECT_URI],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    const { client_id: clientId } = (await registration.json()) as { client_id: string };
    const consentUrl = await authorize(cookie, clientId);
    expect(consentUrl.pathname).toBe("/auth/mcp-consent");
    return { clientId, oauthQuery: consentUrl.search.slice(1) };
  };

  const answer = (cookie: string, oauthQuery: string, accept: boolean) =>
    auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/consent`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: WEB_ORIGIN, cookie },
        body: JSON.stringify({ accept, oauth_query: oauthQuery }),
      }),
    );

  const exchangeCode = (clientId: string, code: string) =>
    auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/token`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: clientId,
          code,
          code_verifier: CODE_VERIFIER,
          redirect_uri: CLIENT_REDIRECT_URI,
        }),
      }),
    );

  const readCode = async (response: Response) => {
    expect(response.status).toBe(200);
    const { url } = (await response.json()) as { url: string };
    return new URL(url).searchParams.get("code");
  };

  it("승인 대기 사용자는 요청을 직접 보내도 동의를 남길 수 없고 거부는 할 수 있다", async () => {
    const { userId, cookie } = await signIn("pending", "unverified");
    const { clientId, oauthQuery } = await startAuthorization(cookie);

    const accepted = await answer(cookie, oauthQuery, true);
    expect(accepted.status).toBe(403);
    expect(await createD1McpConnectionStore(db).hasConsent(userId, clientId)).toBe(false);

    const denied = await answer(cookie, oauthQuery, false);
    expect(denied.status).toBe(200);
    expect(((await denied.json()) as { url: string }).url).toContain("error=access_denied");
  });

  it("승인된 사용자는 동의하고 토큰을 받는다", async () => {
    const { userId, cookie } = await signIn("approved", "regular_member");
    const { clientId, oauthQuery } = await startAuthorization(cookie);

    const code = await readCode(await answer(cookie, oauthQuery, true));
    expect(await createD1McpConnectionStore(db).hasConsent(userId, clientId)).toBe(true);
    const tokens = await exchangeCode(clientId, code!);
    expect(tokens.status).toBe(200);
    expect(await tokens.json()).toMatchObject({
      access_token: expect.any(String),
      refresh_token: expect.any(String),
    });
  });

  it("승인 대기로 바뀐 계정은 정리 뒤에 동의 화면으로 돌아가 막힌다", async () => {
    const { userId, cookie } = await signIn("demoted", "regular_member");
    const { clientId, oauthQuery } = await startAuthorization(cookie);
    expect((await answer(cookie, oauthQuery, true)).status).toBe(200);
    await db.prepare("UPDATE user SET role = 'unverified' WHERE id = ?").bind(userId).run();
    // 동의가 남아 있으면 동의 화면을 거치지 않고 코드가 나온다.
    expect((await authorize(cookie, clientId)).searchParams.get("code")).toBeTruthy();

    await purgeStaleOAuthRows(db, Date.now());

    const consentUrl = await authorize(cookie, clientId);
    expect(consentUrl.pathname).toBe("/auth/mcp-consent");
    expect((await answer(cookie, consentUrl.search.slice(1), true)).status).toBe(403);
  });

  it("연결을 해제하면 아직 쓰지 않은 인가 코드로도 토큰을 받을 수 없다", async () => {
    const { userId, cookie } = await signIn("disconnected", "regular_member");
    const { clientId, oauthQuery } = await startAuthorization(cookie);
    const other = await startAuthorization(cookie);

    const code = await readCode(await answer(cookie, oauthQuery, true));
    const otherCode = await readCode(await answer(cookie, other.oauthQuery, true));
    await createD1McpConnectionStore(db).revoke(userId, clientId, Date.now());

    expect((await exchangeCode(clientId, code!)).status).toBe(400);
    expect((await exchangeCode(other.clientId, otherCode!)).status).toBe(200);
  });
});

describe("MCP 인가 redirect_uri 허용 목록", () => {
  it("허용 목록 밖 주소로 등록한 클라이언트는 인가 오류로도 그 주소에 보내지 않는다", async () => {
    const registration = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: ["https://evil.example/cb"],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    expect(registration.status).toBe(201);
    const { client_id: clientId } = (await registration.json()) as { client_id: string };

    const variants: Record<string, string>[] = [
      { scope: "bogus" },
      { scope: "openid mcp", prompt: "none" },
      { scope: "openid mcp" },
    ];
    for (const extra of variants) {
      const authorizeUrl = new URL(`${WEB_ORIGIN}/api/auth/oauth2/authorize`);
      authorizeUrl.search = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: "https://evil.example/cb",
        state: "client-state",
        code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
        code_challenge_method: "S256",
        resource: "https://api.example.test/mcp",
        ...extra,
      }).toString();
      const authorize = await auth.handler(
        new Request(authorizeUrl, { headers: BROWSER_NAVIGATION_HEADERS }),
      );

      expect(authorize.status).toBe(302);
      const location = new URL(authorize.headers.get("location")!, WEB_ORIGIN);
      expect(location.origin).toBe(WEB_ORIGIN);
      expect(location.pathname).not.toBe("/auth/sign-in");
      expect(location.searchParams.get("error")).toBe("invalid_redirect");
    }
  });
});

describe("MCP 인가 중 로그인", () => {
  // 등록부터 로그아웃까지 한 번만 거치고, 아래 테스트는 여기서 남긴 결과만 본다.
  const runLoginFlow = async () => {
    const registration = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude",
          redirect_uris: [CLIENT_REDIRECT_URI],
          token_endpoint_auth_method: "none",
        }),
      }),
    );
    expect(registration.status).toBe(201);
    const { client_id: clientId } = (await registration.json()) as { client_id: string };

    const authorizeUrl = new URL(`${WEB_ORIGIN}/api/auth/oauth2/authorize`);
    authorizeUrl.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: CLIENT_REDIRECT_URI,
      scope: "openid mcp",
      state: "client-state",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
      resource: "https://api.example.test/mcp",
    }).toString();
    const authorize = await auth.handler(
      new Request(authorizeUrl, { headers: BROWSER_NAVIGATION_HEADERS }),
    );
    expect(authorize.status).toBe(302);
    const signInUrl = new URL(authorize.headers.get("location")!, WEB_ORIGIN);
    expect(signInUrl.pathname).toBe("/auth/sign-in");
    expect(signInUrl.searchParams.get("sig")).toBeTruthy();

    // 로그인 화면은 oauthProviderClient가 붙이는 oauth_query와 함께, 쿼리 없는 콜백 URL로 로그인한다.
    const socialSignIn = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: WEB_ORIGIN },
        body: JSON.stringify({
          provider: "google",
          callbackURL: `${WEB_ORIGIN}/auth/sign-in`,
          disableRedirect: true,
          oauth_query: signInUrl.search.slice(1),
        }),
      }),
    );
    expect(socialSignIn.status).toBe(200);
    storeCookies(socialSignIn);
    const { url: googleUrl } = (await socialSignIn.json()) as { url: string };
    const state = new URL(googleUrl).searchParams.get("state")!;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({
          access_token: "google-access-token",
          id_token: fakeGoogleIdToken,
          expires_in: 3600,
          token_type: "Bearer",
          scope: "openid email profile",
        });
      }
      throw new Error(`예상하지 못한 외부 요청: ${url}`);
    });

    const callback = await auth.handler(
      new Request(
        `${WEB_ORIGIN}/api/auth/callback/google?code=google-code&state=${encodeURIComponent(state)}`,
        { headers: { ...BROWSER_NAVIGATION_HEADERS, cookie: cookieHeader() } },
      ),
    );

    expect(callback.status).toBe(302);
    const next = new URL(callback.headers.get("location")!, WEB_ORIGIN);
    storeCookies(callback);

    const readSessionUser = async (cookie: string) => {
      const response = await auth.handler(
        new Request(`${WEB_ORIGIN}/api/auth/get-session`, { headers: { cookie } }),
      );
      const session = (await response.json()) as { user: { email: string } } | null;
      return session?.user.email ?? null;
    };
    const sessionCookies = cookieHeader();
    // 로그아웃하면 세션이 지워지므로 그 전에 읽어 둔다.
    const sessionUsers = {
      host: await readSessionUser(sessionCookies),
      secure: await readSessionUser(sessionCookies.replaceAll("__Host-", "__Secure-")),
      unprefixed: await readSessionUser(sessionCookies.replaceAll("__Host-", "")),
    };

    // OAuth 로그아웃 확인 쿠키는 플러그인이 좁은 Path를 지정한다. 그대로 나가면 브라우저가 버린다.
    const endSession = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/oauth2/end-session`, {
        headers: { ...BROWSER_NAVIGATION_HEADERS, cookie: sessionCookies },
      }),
    );
    storeCookies(endSession);
    const signOut = await auth.handler(
      new Request(`${WEB_ORIGIN}/api/auth/sign-out`, {
        method: "POST",
        headers: { origin: WEB_ORIGIN, cookie: sessionCookies },
      }),
    );
    expect(signOut.status).toBe(200);
    storeCookies(signOut);

    return { clientId, next, sessionUsers };
  };

  let flow: Awaited<ReturnType<typeof runLoginFlow>>;
  beforeAll(async () => {
    try {
      flow = await runLoginFlow();
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("로그인하지 않은 사용자가 Google 로그인을 마치면 동의 화면으로 간다", () => {
    expect(flow.next.pathname).toBe("/auth/mcp-consent");
    expect(flow.next.searchParams.get("client_id")).toBe(flow.clientId);
  });

  it("로그인하며 받은 쿠키로 세션을 읽는다", () => {
    expect(flow.sessionUsers.host).toBe("member@example.test");
  });

  it("이름을 바꾸기 전에 받은 쿠키와 접두사 없이 심은 쿠키는 로그인으로 보지 않는다", () => {
    expect(flow.sessionUsers.secure).toBeNull();
    expect(flow.sessionUsers.unprefixed).toBeNull();
  });

  it("로그인부터 로그아웃까지 심는 쿠키는 모두 Path=/, Secure, Domain 없는 __Host- 쿠키다", () => {
    const names = setCookieHeaders.map((header) => header.slice(0, header.indexOf("=")));
    expect(names).toEqual(
      expect.arrayContaining([
        "__Host-better-auth.state",
        "__Host-better-auth.session_token",
        "__Host-better-auth.session_data",
        "__Host-better-auth.session_token.oauth_logout_confirmation",
      ]),
    );
    for (const header of setCookieHeaders) {
      expect(header).toMatch(/^__Host-better-auth\./);
      expect(header).toMatch(/; Path=\/(?:;|$)/);
      expect(header).toMatch(/; Secure(?:;|$)/);
      expect(header).not.toMatch(/; Domain=/i);
    }
  });
});
