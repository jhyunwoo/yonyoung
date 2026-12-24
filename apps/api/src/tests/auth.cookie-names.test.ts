import { describe, expect, it } from "vitest";
import { createAuth } from "../platform/auth/better-auth";

const createStatement = () => {
  const statement = {
    bind: () => statement,
    all: async () => ({ results: [], success: true, meta: {} }),
    raw: async () => [],
    first: async () => null,
    run: async () => ({ results: [], success: true, meta: { changes: 1 } }),
  };
  return statement;
};

const readAuthCookies = async (baseURL: string) => {
  const database = {
    prepare: () => createStatement(),
    batch: async () => [],
  } as unknown as D1Database;
  const context = await createAuth(database, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_TRUSTED_ORIGINS: baseURL,
    BETTER_AUTH_SECRET: "test-secret-that-is-at-least-32-characters-long",
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    MCP_RESOURCE_URL: `${baseURL}/mcp`,
    MCP_AUTH_ISSUER: `${baseURL}/api/auth`,
  }).$context;
  return [...Object.values(context.authCookies), context.createAuthCookie("state")];
};

describe("인증 쿠키 이름", () => {
  // dev.yonyoung.moveto.kr 은 하위 도메인끼리 쿠키를 나눌 수 있는 주소다. __Host- 쿠키에는
  // Domain 을 붙일 수 없으므로 이런 주소에서도 Domain 이 없어야 한다.
  it.each(["https://yonyoung.yonsei.ac.kr", "https://dev.yonyoung.moveto.kr"])(
    "%s 에서는 모두 __Host- 로 시작하고 Secure, Path=/, Domain 없음을 지킨다",
    async (baseURL) => {
      const cookies = await readAuthCookies(baseURL);

      expect(cookies.map((cookie) => cookie.name)).toEqual([
        "__Host-better-auth.session_token",
        "__Host-better-auth.session_data",
        "__Host-better-auth.dont_remember",
        "__Host-better-auth.account_data",
        "__Host-better-auth.state",
      ]);
      for (const { attributes } of cookies) {
        expect(attributes).toMatchObject({
          secure: true,
          httpOnly: true,
          sameSite: "lax",
          path: "/",
        });
        expect(attributes.domain).toBeUndefined();
      }
    },
  );

  it("HTTP 로컬 개발에서는 접두사 없는 이름을 그대로 쓴다", async () => {
    const cookies = await readAuthCookies("http://localhost:8787");

    expect(cookies[0]).toMatchObject({
      name: "better-auth.session_token",
      attributes: { secure: false, path: "/" },
    });
    expect(cookies.every((cookie) => cookie.name.startsWith("better-auth."))).toBe(true);
    expect(cookies.every((cookie) => cookie.attributes.domain === undefined)).toBe(true);
  });
});
