import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app/createApp";
import { createAuth } from "../../src/platform/auth/better-auth";
import { dropNonPrintableCookieNames } from "../../src/platform/auth/cookie-names";

const WEB_ORIGIN = "https://web.example.test";
const SECRET = "test-secret-that-is-at-least-32-characters-long";
const COOKIE_NAME = "__Host-better-auth.session_token";
const db = env.db as D1Database;
const bindings = {
  ...env,
  BETTER_AUTH_URL: WEB_ORIGIN,
  BETTER_AUTH_TRUSTED_ORIGINS: WEB_ORIGIN,
  BETTER_AUTH_SECRET: SECRET,
  GOOGLE_CLIENT_ID: "google-id",
  GOOGLE_CLIENT_SECRET: "google-secret",
};
const app = createApp();

const signCookieValue = async (value: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  const encoded = btoa(String.fromCharCode(...new Uint8Array(signature)));
  return encodeURIComponent(`${value}.${encoded}`);
};

/** 사용자를 만들고 로그인시킨 뒤, 서명된 세션 쿠키 값을 돌려준다. */
const signIn = async (name: string) => {
  const { internalAdapter } = await createAuth(db, bindings).$context;
  const user = await internalAdapter.createUser(
    { name, email: `${name}@example.test`, emailVerified: true },
    { method: "email-password" },
  );
  await db.prepare("UPDATE user SET role = 'regular_member' WHERE id = ?").bind(user.id).run();
  const session = await internalAdapter.createSession(user.id);
  return { id: user.id, cookieValue: await signCookieValue(session.token) };
};

let victim: Awaited<ReturnType<typeof signIn>>;
let attacker: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS as D1Migration[]);
  victim = await signIn("victim");
  attacker = await signIn("attacker");
});

const send = (method: string, path: string, cookie: string, body?: object) =>
  app.request(
    `${WEB_ORIGIN}${path}`,
    {
      method,
      headers: { cookie, origin: WEB_ORIGIN, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    },
    bindings,
  );

const readAuthSessionUserId = async (cookie: string) => {
  const response = await send("GET", "/api/auth/get-session", cookie);
  expect(response.status).toBe(200);
  return ((await response.json()) as { user: { id: string } } | null)?.user.id ?? null;
};

describe("세션 쿠키 이름", () => {
  it("정상 이름은 두 경로의 읽기와 쓰기에서 모두 인정한다", async () => {
    const cookie = `theme=dark; ${COOKIE_NAME}=${victim.cookieValue}`;

    expect(await readAuthSessionUserId(cookie)).toBe(victim.id);
    expect((await send("POST", "/api/auth/revoke-other-sessions", cookie, {})).status).toBe(200);
    const me = await send("GET", "/api/users/me", cookie);
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ data: { id: victim.id } });
    const update = await send("PATCH", `/api/users/${victim.id}`, cookie, { department: "국문과" });
    expect(update.status).toBe(200);
  });

  it("값에 한글이 든 다른 쿠키와 정상 이름은 그대로 둔다", async () => {
    const cookie = `nickname=연영=회; theme=dark;\t${COOKIE_NAME}=${victim.cookieValue}`;
    const filter = (value: string) =>
      dropNonPrintableCookieNames(new Headers({ cookie: value })).get("cookie");

    expect(filter(cookie)).toBe(cookie);
    expect(filter(`\x0b${COOKIE_NAME}=planted;${cookie}`)).toBe(cookie);
    expect(await readAuthSessionUserId(cookie)).toBe(victim.id);
    expect((await send("GET", "/api/users/me", cookie)).status).toBe(200);
  });

  // 브라우저는 이런 이름을 __Host- 로 보지 않아 형제 도메인이 Domain을 붙여 심을 수 있지만,
  // Better Auth는 이름을 trim()해 정상 세션 쿠키로 읽는다.
  describe.each([
    ["U+00A0", "\u00a0"],
    ["U+2000", "\u2000"],
    ["U+FEFF", "\ufeff"],
    ["U+2028", "\u2028"],
    ["VT", "\x0b"],
    ["FF", "\x0c"],
  ])("이름 앞에 %s 를 붙인 쿠키", (_label, space) => {
    const planted = () => `${space}${COOKIE_NAME}=${attacker.cookieValue}`;

    it("인증 처리기의 읽기와 쓰기에서 인정하지 않는다", async () => {
      expect(await readAuthSessionUserId(planted())).toBeNull();
      const write = await send("POST", "/api/auth/revoke-other-sessions", planted(), {});
      expect(write.status).toBe(401);
    });

    it("일반 API의 읽기와 쓰기에서 인정하지 않는다", async () => {
      expect((await send("GET", "/api/users/me", planted())).status).toBe(401);
      const write = await send("PATCH", `/api/users/${attacker.id}`, planted(), {
        department: "국문과",
      });
      expect(write.status).toBe(401);
    });

    it("정상 쿠키보다 앞에 있어도 정상 쿠키의 사용자로 처리한다", async () => {
      const cookie = `${planted()}; ${COOKIE_NAME}=${victim.cookieValue}`;

      expect(await readAuthSessionUserId(cookie)).toBe(victim.id);
      const me = await send("GET", "/api/users/me", cookie);
      expect(await me.json()).toMatchObject({ data: { id: victim.id } });
    });
  });
});
