import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt, openAPI } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import * as schema from "../db/schema";
import { createDb } from "../db/client";
import type { AppBindings } from "../../shared/env/bindings";
import {
  resolveAuthRuntimeEnv,
  type AuthRuntimeEnv,
} from "../../shared/env/runtime-env";
import { isHttpUrl } from "../../shared/validation/url";
import { isAllowedMcpRedirectUri } from "./mcp-redirect";
import { logBetterAuthMessage } from "./auth-logger";

const LOCAL_HOSTNAME = "localhost";

export const MCP_OAUTH_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "mcp",
];
const MCP_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const MCP_REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

/**
 * 서명 키로 인증하는 클라이언트(private_key_jwt)는 토큰 요청마다 재사용 방지용 행을 D1에 남기고, 그
 * 행을 지우는 곳이 없다. 등록은 로그인 없이 열려 있어 누구나 한 번 등록한 뒤 D1에 무제한으로 쓸 수
 * 있으므로 받지 않는다. Claude·ChatGPT는 none이나 client_secret_post로 등록한다. 등록 스키마가 나중에
 * 값을 다듬으므로(앞뒤 공백 제거) 막을 값이 아니라 받을 값을 정해 둔다.
 */
const CLIENT_AUTH_METHODS = [
  "none",
  "client_secret_basic",
  "client_secret_post",
] as const;

const rejectKeySignedClientRegistration = createAuthMiddleware(async (ctx) => {
  const method = (
    ctx.body as { token_endpoint_auth_method?: unknown } | undefined
  )?.token_endpoint_auth_method;
  if (
    ctx.path === "/oauth2/register" &&
    method !== undefined &&
    !(CLIENT_AUTH_METHODS as readonly unknown[]).includes(method)
  ) {
    throw new APIError("BAD_REQUEST", {
      error: "invalid_client_metadata",
      error_description: `token_endpoint_auth_method must be one of ${CLIENT_AUTH_METHODS.join(", ")}`,
    });
  }
});

const assertSafePublicUserUrls = (user: unknown): void => {
  if (!user || typeof user !== "object") {
    return;
  }

  const fields = user as {
    image?: unknown;
    personalLink?: unknown;
  };
  for (const [fieldName, value] of [
    ["image", fields.image],
    ["personalLink", fields.personalLink],
  ] as const) {
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value !== "string" || !isHttpUrl(value)) {
      throw new APIError("BAD_REQUEST", {
        message: `${fieldName}은 http(s) URL만 사용할 수 있습니다.`,
      });
    }
  }
};

const isIpHostname = (hostname: string): boolean => {
  return /^[0-9.]+$/.test(hostname) || hostname.includes(":");
};

const parseHostname = (value: string): string | undefined => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

const parseHost = (value: string): string | undefined => {
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return undefined;
  }
};

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  "ac.kr",
  "co.kr",
  "go.kr",
  "or.kr",
  "ne.kr",
  "re.kr",
  "pe.kr",
  "co.uk",
  "ac.uk",
  "org.uk",
  "me.uk",
  "co.jp",
  "ac.jp",
  "or.jp",
  "ne.jp",
  "com.au",
  "org.au",
  "edu.au",
  "net.au",
  "com.br",
  "org.br",
  "net.br",
]);

export const resolveCrossSubDomainCookieDomain = (
  baseURL: string,
): string | undefined => {
  try {
    const hostname = new URL(baseURL).hostname.toLowerCase();
    if (hostname === LOCAL_HOSTNAME || isIpHostname(hostname)) {
      return undefined;
    }

    const labels = hostname.split(".").filter(Boolean);
    if (labels.length < 3) {
      return undefined;
    }

    const lastTwo = labels.slice(-2).join(".");
    if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo) && labels.length < 5) {
      return undefined;
    }

    return labels.slice(1).join(".");
  } catch {
    return undefined;
  }
};

export const resolveAuthAllowedHosts = (
  baseURL: string,
  trustedOrigins: string[],
): string[] => {
  const hosts = new Set<string>();
  const baseHost = parseHost(baseURL);
  if (baseHost) {
    hosts.add(baseHost);
  }

  for (const origin of trustedOrigins) {
    const host = parseHost(origin);
    if (host) {
      hosts.add(host);
    }
  }

  return [...hosts];
};

export const shouldEnableCrossSubDomainCookies = (
  cookieDomain: string | undefined,
  trustedOrigins: string[],
): boolean => {
  if (!cookieDomain) {
    return false;
  }

  const normalizedCookieDomain = cookieDomain.toLowerCase();
  const suffix = `.${normalizedCookieDomain}`;

  return trustedOrigins.every((origin) => {
    const hostname = parseHostname(origin);
    if (!hostname) {
      return false;
    }

    return hostname === normalizedCookieDomain || hostname.endsWith(suffix);
  });
};

export const createAuthWithEnv = (
  database: D1Database,
  env: AuthRuntimeEnv,
) => {
  const db = createDb(database);
  const crossSubDomainCookieDomain = resolveCrossSubDomainCookieDomain(
    env.baseURL,
  );
  const useHostCookies = env.baseURL.startsWith("https://");
  // __Host- 쿠키에는 Domain을 붙일 수 없어 하위 도메인끼리 나눌 수 없다.
  const enableCrossSubDomainCookies =
    !useHostCookies &&
    shouldEnableCrossSubDomainCookies(
      crossSubDomainCookieDomain,
      env.trustedOrigins,
    );
  const authAllowedHosts = resolveAuthAllowedHosts(
    env.baseURL,
    env.trustedOrigins,
  );
  const baseURLProtocol = useHostCookies ? "https" : "http";

  return betterAuth({
    baseURL: {
      allowedHosts: authAllowedHosts,
      fallback: env.baseURL,
      protocol: baseURLProtocol,
    },
    basePath: "/api/auth",
    logger: { log: logBetterAuthMessage },
    // jwt 플러그인의 /token은 OAuth 토큰 엔드포인트와 겹친다(Better Auth 문서 권장).
    // /update-user는 프로필 계약(PATCH /api/users/{id})의 검증·감사 로그를 거치지 않고 이름과
    // 학번·연락처를 바꿀 수 있어 막는다. 웹은 이 엔드포인트를 쓰지 않는다.
    // /oauth2/create-client는 로그인한 누구나(승인 대기 포함) OAuth 클라이언트 행을 만들 수 있게
    // 한다. 클라이언트는 익명 등록(/oauth2/register)으로만 만들고, 그 경로는 횟수를 제한한다.
    // 계정 연결·Google 토큰 조회는 웹이 쓰지 않는다. /link-social은 승인 전 계정도 횟수 제한 없이
    // D1에 행을 남길 수 있고, 토큰 조회는 훔친 세션으로 Google 토큰까지 얻게 한다.
    disabledPaths: [
      "/token",
      "/update-user",
      "/oauth2/create-client",
      "/link-social",
      "/unlink-account",
      "/get-access-token",
      "/refresh-token",
      "/account-info",
    ],
    hooks: { before: rejectKeySignedClientRegistration },
    secret: env.secret,
    trustedOrigins: env.trustedOrigins,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            assertSafePublicUserUrls(user);
          },
        },
        update: {
          before: async (user) => {
            assertSafePublicUserUrls(user);
          },
        },
      },
    },
    socialProviders: {
      google: {
        clientId: env.googleClientId,
        clientSecret: env.googleClientSecret,
      },
    },
    emailAndPassword: {
      enabled: env.emailAndPasswordEnabled,
    },
    session: {
      // 세션 데이터를 서명된 쿠키에 단기 캐시해 요청마다 발생하던
      // D1 세션 조회(원거리 리전에서 왕복 ~200ms)를 제거한다.
      // 권한(role)은 어차피 getActorFromSession에서 매 요청 DB로 재확인하므로
      // 인가 정확도에는 영향이 없다. 세션 폐기 전파 지연은 최대 5분.
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    user: {
      additionalFields: {
        familyName: {
          type: "string",
          required: false,
        },
        givenName: {
          type: "string",
          required: false,
        },
        college: {
          type: "string",
          required: false,
        },
        department: {
          type: "string",
          required: false,
        },
        studentNumber: {
          type: "string",
          required: false,
        },
        phoneNumber: {
          type: "string",
          required: false,
        },
        collaborationAvailable: {
          type: "boolean",
          required: false,
          defaultValue: false,
        },
        personalLink: {
          type: "string",
          required: false,
        },
        role: {
          type: "string",
          required: false,
          input: false,
          defaultValue: "unverified",
        },
        generationId: {
          type: "string",
          required: false,
          input: false,
        },
        latestGenerationSortOrder: {
          type: "number",
          required: false,
          input: false,
        },
      },
    },
    plugins: [
      openAPI({
        disableDefaultReference: true,
      }),
      // issuer는 요청 호스트와 무관하게 고정한다. MCP 리소스 서버가 같은 값으로 검증한다.
      jwt({ jwt: { issuer: env.mcpIssuer } }),
      mcp({
        loginPage: "/auth/sign-in",
        consentPage: "/auth/mcp-consent",
        resource: env.mcpResourceUrl,
        scopes: MCP_OAUTH_SCOPES,
        clientRegistrationDefaultScopes: MCP_OAUTH_SCOPES,
        // Claude·ChatGPT가 쓰는 DCR. CIMD는 Workers에서 DNS 고정을 보장할 수 없어 쓰지 않는다.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        advertisedMetadata: {
          token_endpoint_auth_methods_supported: [...CLIENT_AUTH_METHODS],
        },
        // 등록은 열려 있으므로 돌아갈 주소는 인가 시점에 허용 목록으로 제한한다.
        validateRedirectUri: (uri, _registeredUris, defaultResult) =>
          defaultResult && isAllowedMcpRedirectUri(uri),
        accessTokenExpiresIn: MCP_ACCESS_TOKEN_TTL_SECONDS,
        refreshTokenExpiresIn: MCP_REFRESH_TOKEN_TTL_SECONDS,
      }),
    ],
    advanced: {
      trustedProxyHeaders: true,
      // 브라우저는 Domain을 붙인 __Host- 쿠키를 받지 않으므로, 같은 yonsei.ac.kr 아래의 다른 사이트가
      // 같은 이름의 쿠키를 심지 못한다. 다만 이름 앞에 유니코드 공백을 붙이면 브라우저가 __Host-로 보지
      // 않을 수 있어, 그런 쿠키는 cookie-names.ts가 Better Auth에 넘기기 전에 뺀다.
      // useSecureCookies는 이름 앞에 __Secure-를 덧붙이므로 끄고, Secure 속성은 아래에서 직접 켠다.
      // 이름을 바꾸면 auth.routes.ts의 SESSION_CACHE_COOKIE_PATTERN과 웹 proxy.ts도 함께 바꾼다.
      useSecureCookies: false,
      cookiePrefix: useHostCookies ? "__Host-better-auth" : "better-auth",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: useHostCookies,
      },
      ...(enableCrossSubDomainCookies && crossSubDomainCookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: crossSubDomainCookieDomain,
            },
          }
        : {}),
    },
  });
};

export const getAuthCorsOrigins = (env?: Partial<AppBindings>): string[] => {
  return resolveAuthRuntimeEnv(env, true).trustedOrigins;
};

/**
 * D1 바인딩별 · 설정 서명별 인스턴스 캐시.
 *
 * `/api/auth/*`는 요청 오리진을, 나머지 라우트의 세션 조회는 env의 BETTER_AUTH_URL을 baseURL로
 * 쓴다. 서명 하나만 기억하면 두 경로가 번갈아 들어올 때마다 betterAuth()와 drizzle 어댑터를
 * 다시 만든다. 서명별로 몇 개만 보관해 재생성을 없앤다.
 */
const AUTH_CACHE_MAX_ENTRIES_PER_DATABASE = 4;
const authCache = new WeakMap<
  D1Database,
  Map<string, ReturnType<typeof createAuthWithEnv>>
>();

const buildAuthCacheSignature = (env: AuthRuntimeEnv): string =>
  [
    env.baseURL,
    env.secret,
    env.trustedOrigins.join(","),
    env.googleClientId,
    env.googleClientSecret,
    String(env.emailAndPasswordEnabled),
    env.mcpResourceUrl,
    env.mcpIssuer,
  ].join("|");

export const createAuth = (
  database: D1Database,
  env?: Partial<AppBindings>,
) => {
  const resolvedEnv = resolveAuthRuntimeEnv(env, false);
  const envSignature = buildAuthCacheSignature(resolvedEnv);

  let instances = authCache.get(database);
  if (!instances) {
    instances = new Map();
    authCache.set(database, instances);
  }

  const cachedAuth = instances.get(envSignature);
  if (cachedAuth) {
    return cachedAuth;
  }

  const auth = createAuthWithEnv(database, resolvedEnv);
  if (instances.size >= AUTH_CACHE_MAX_ENTRIES_PER_DATABASE) {
    const oldestSignature = instances.keys().next().value;
    if (oldestSignature !== undefined) {
      instances.delete(oldestSignature);
    }
  }
  instances.set(envSignature, auth);
  // 플러그인 init이 실패하면 $context는 영구히 reject된다.
  // 실패한 인스턴스를 캐시에 남기면 isolate가 재활용될 때까지 인증이 전부 실패하므로 지운다.
  // 호출자는 여전히 같은 reject를 받는다.
  void auth.$context.catch(() => {
    if (instances.get(envSignature) === auth) {
      instances.delete(envSignature);
    }
  });

  return auth;
};
