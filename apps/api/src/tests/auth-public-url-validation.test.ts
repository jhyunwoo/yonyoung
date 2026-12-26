import { beforeEach, describe, expect, it, vi } from "vitest";

const betterAuthMock = vi.hoisted(() =>
  vi.fn((options: unknown) => ({
    handler: vi.fn(),
    options,
    $context: Promise.resolve({}),
  })),
);

vi.mock("better-auth", () => ({ betterAuth: betterAuthMock }));
vi.mock("better-auth/adapters/drizzle", () => ({
  drizzleAdapter: vi.fn(() => ({ adapter: "mock" })),
}));
vi.mock("better-auth/plugins", () => ({
  openAPI: vi.fn(() => ({ id: "open-api-mock" })),
  jwt: vi.fn(() => ({ id: "jwt-mock" })),
}));
vi.mock("../platform/db/client", () => ({ createDb: vi.fn(() => ({ db: "mock" })) }));

import { createAuth } from "../platform/auth/better-auth";

type UserBeforeHook = (user: unknown) => Promise<unknown>;

const createHooks = () => {
  createAuth({} as D1Database, {
    BETTER_AUTH_URL: "https://api.example.com",
    BETTER_AUTH_TRUSTED_ORIGINS: "https://www.example.com",
    BETTER_AUTH_SECRET: "test-better-auth-secret-at-least-32-characters",
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_CLIENT_SECRET: "google-client-secret",
  });

  const options = betterAuthMock.mock.calls[0]?.[0] as {
    databaseHooks: {
      user: {
        create: { before: UserBeforeHook };
        update: { before: UserBeforeHook };
      };
    };
  };
  return options.databaseHooks.user;
};

describe("Better Auth public URL validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("가입 및 auth 사용자 수정에서 실행 가능한 URL 스킴을 거부한다", async () => {
    const hooks = createHooks();

    await expect(
      hooks.create.before({ personalLink: "javascript:alert(1)" }),
    ).rejects.toThrow("personalLink은 http(s) URL만 사용할 수 있습니다.");
    await expect(
      hooks.update.before({ image: "data:image/svg+xml,<svg></svg>" }),
    ).rejects.toThrow("image은 http(s) URL만 사용할 수 있습니다.");
  });

  it("가입 및 auth 사용자 수정에서 정상 HTTP(S) URL을 허용한다", async () => {
    const hooks = createHooks();

    await expect(
      hooks.create.before({ personalLink: "https://example.com/portfolio" }),
    ).resolves.toBeUndefined();
    await expect(
      hooks.update.before({ image: "http://images.example.com/profile.png" }),
    ).resolves.toBeUndefined();
  });
});

describe("Better Auth 기본 엔드포인트 노출", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("프로필 계약을 우회하는 /update-user 를 비활성화한다", () => {
    createHooks();

    const options = betterAuthMock.mock.calls[0]?.[0] as {
      disabledPaths: string[];
    };
    expect(options.disabledPaths).toContain("/update-user");
  });

  it("로그인 사용자용 OAuth 클라이언트 생성 엔드포인트를 비활성화한다", () => {
    createHooks();

    const options = betterAuthMock.mock.calls[0]?.[0] as {
      disabledPaths: string[];
    };
    expect(options.disabledPaths).toContain("/oauth2/create-client");
  });

  it("로그인 사용자용 OAuth 클라이언트 수정 엔드포인트를 비활성화한다", () => {
    createHooks();

    const options = betterAuthMock.mock.calls[0]?.[0] as {
      disabledPaths: string[];
    };
    expect(options.disabledPaths).toContain("/oauth2/update-client");
  });

  it("쓰지 않는 Google 계정 연결·토큰 조회 엔드포인트를 비활성화한다", () => {
    createHooks();

    const options = betterAuthMock.mock.calls[0]?.[0] as {
      disabledPaths: string[];
    };
    expect(options.disabledPaths).toEqual(
      expect.arrayContaining([
        "/link-social",
        "/unlink-account",
        "/get-access-token",
        "/refresh-token",
        "/account-info",
      ]),
    );
  });
});
