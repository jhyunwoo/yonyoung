import "server-only";

import { apiFetch } from "@/server/http/api-fetch";
import { cache } from "react";
import { forbidden, redirect } from "next/navigation";
import { fetchSessionFromApi } from "@/features/auth/server/auth-server";
import {
  AUTH_PROFILE_PATH,
  DASHBOARD_PATH,
  canManageGenerations,
  canManageGlobalUsers,
  hasCompletedRequiredProfile,
  resolvePostSignInPath,
} from "@/features/auth/model/auth-shared";
import type { AuthSession } from "@/features/auth/model/auth-shared";
import {
  asRecord,
  applyForwardedRequestContextHeaders,
  clearTimeoutController,
  createTimeoutController,
  unwrapDataEnvelope,
} from "@/shared/http/http";
import { getApiBaseUrl } from "@/server/env";
import { readCookieHeader } from "@/server/http/cookie-header";
import { readServerForwardedRequestContext } from "@/server/http/request-context";
import { trimToNull } from "@/shared/utils/trim-to-null";

const SIGN_IN_PATH = "/auth/sign-in";
const USER_PATH_PREFIX = "/api/users";
const CURRENT_USER_PATH = `${USER_PATH_PREFIX}/me`;
/** 프로필 조회는 보조 정보라 실패하면 세션 값으로 폴백한다. 렌더가 매달리지 않게 상한을 둔다. */
const PROFILE_REQUEST_TIMEOUT_MS = 8000;

const sanitizeProfileRecord = (value: unknown): Record<string, unknown> | null => {
  const source = asRecord(value);
  if (!source) {
    return null;
  }

  const output: Record<string, unknown> = {};

  const id = trimToNull(source.id);
  if (id) {
    output.id = id;
  }

  const stringOrNullFields = [
    "email",
    "name",
    "image",
    "familyName",
    "givenName",
    "college",
    "department",
    "studentNumber",
    "phoneNumber",
    "personalLink",
    "role",
    "generationId",
  ] as const;
  for (const key of stringOrNullFields) {
    const fieldValue = source[key];
    if (typeof fieldValue === "string" || fieldValue === null) {
      output[key] = fieldValue;
    }
  }

  if (typeof source.collaborationAvailable === "boolean") {
    output.collaborationAvailable = source.collaborationAvailable;
  }

  const showcaseImageUrls = source.showcaseImageUrls;
  if (Array.isArray(showcaseImageUrls)) {
    output.showcaseImageUrls = showcaseImageUrls.filter(
      (item): item is string => typeof item === "string",
    );
  }

  const generationIds = source.generationIds;
  if (Array.isArray(generationIds)) {
    output.generationIds = generationIds
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  if (
    typeof source.latestGenerationSortOrder === "number" &&
    Number.isFinite(source.latestGenerationSortOrder)
  ) {
    output.latestGenerationSortOrder = source.latestGenerationSortOrder;
  }

  return Object.keys(output).length > 0 ? output : null;
};

// React cache()로 요청 단위 dedupe: layout/page/액션이 각각 호출해도 API 왕복은 요청당 1회
const getSession = cache(async (): Promise<AuthSession | null> => {
  const cookieHeader = await readCookieHeader();
  return fetchSessionFromApi(cookieHeader);
});

/** 사용자 조회 요청에 붙일 헤더. 쿠키가 없으면 인증 없이 나가고 API 가 거절한다. */
const buildForwardedHeaders = async (): Promise<Headers> => {
  const cookieHeader = await readCookieHeader();
  const headers = new Headers({
    Accept: "application/json",
  });
  if (!cookieHeader) {
    return headers;
  }

  headers.set("cookie", cookieHeader);
  applyForwardedRequestContextHeaders(headers, await readServerForwardedRequestContext());
  return headers;
};

/**
 * `GET /api/users/me` — 세션을 인자로 받지 않는다.
 *
 * 쿠키만 있으면 되는 요청이라 세션 조회가 끝나기를 기다릴 이유가 없다. 이렇게
 * 떼어 두면 호출부가 `Promise.all([getSession(), getCurrentUserMe()])` 로 두 왕복을
 * 겹칠 수 있다 — 대시보드 진입 경로에서 직렬 왕복이 하나 줄어든다.
 * `cache()` 로 감싸 요청당 한 번만 나간다.
 */
const getCurrentUserMe = cache(async (): Promise<Record<string, unknown> | null> => {
  const headers = await buildForwardedHeaders();
  const { controller, timeoutId } = createTimeoutController(PROFILE_REQUEST_TIMEOUT_MS);

  try {
    const response = await apiFetch(`${getApiBaseUrl()}${CURRENT_USER_PATH}`, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json().catch(() => null)) as unknown;
    return sanitizeProfileRecord(unwrapDataEnvelope(payload));
  } catch {
    return null;
  } finally {
    clearTimeoutController(timeoutId);
  }
});

// getSession이 캐시되어 동일 요청 내 session 객체 참조가 같으므로 인자 기반 dedupe가 성립
const getCurrentUserProfile = cache(
  async (session: AuthSession): Promise<Record<string, unknown> | null> => {
    const fromCurrentUser = await getCurrentUserMe();
    if (fromCurrentUser) {
      return fromCurrentUser;
    }

    const headers = await buildForwardedHeaders();
    // 폴백 조회 두 건(단건 → 목록)이 함께 같은 상한 안에서 끝나야 렌더가 매달리지 않는다.
    const { controller, timeoutId } = createTimeoutController(PROFILE_REQUEST_TIMEOUT_MS);

    try {
      const userByIdResponse = await apiFetch(
        `${getApiBaseUrl()}${USER_PATH_PREFIX}/${encodeURIComponent(session.user.id)}`,
        {
          method: "GET",
          headers,
          cache: "no-store",
          signal: controller.signal,
        },
      );

      if (userByIdResponse.ok) {
        const payload = (await userByIdResponse.json().catch(() => null)) as unknown;
        return sanitizeProfileRecord(unwrapDataEnvelope(payload));
      }

      const normalizedEmail = session.user.email.trim().toLowerCase();
      if (normalizedEmail.length === 0) {
        return null;
      }

      const usersResponse = await apiFetch(`${getApiBaseUrl()}${USER_PATH_PREFIX}`, {
        method: "GET",
        headers,
        cache: "no-store",
        signal: controller.signal,
      });
      if (!usersResponse.ok) {
        return null;
      }

      const usersPayload = (await usersResponse.json().catch(() => null)) as unknown;
      const users = unwrapDataEnvelope(usersPayload);
      if (!Array.isArray(users)) {
        return null;
      }

      const matchedUser = users.find((user) => {
        const userRecord = asRecord(user);
        const email = userRecord?.email;
        return (
          typeof email === "string" && email.trim().toLowerCase() === normalizedEmail
        );
      });

      return sanitizeProfileRecord(matchedUser);
    } catch {
      return null;
    } finally {
      clearTimeoutController(timeoutId);
    }
  },
);

type AccessPredicate = (session: AuthSession) => boolean;

const requireSession = async (redirectTo = SIGN_IN_PATH): Promise<AuthSession> => {
  const session = await getSession();

  if (!session) {
    redirect(redirectTo);
  }

  return session;
};

const requireAccess = async (
  predicate: AccessPredicate,
  redirectTo = SIGN_IN_PATH,
): Promise<AuthSession> => {
  const session = await getSession();

  if (!session || !predicate(session)) {
    redirect(redirectTo);
  }

  return session;
};

const redirectIfProfileIncomplete = async (
  session: AuthSession,
  redirectTo = AUTH_PROFILE_PATH,
): Promise<void> => {
  const profile =
    (await getCurrentUserProfile(session)) ?? sanitizeProfileRecord(session.user);
  if (!hasCompletedRequiredProfile(profile)) {
    redirect(redirectTo);
  }
};

const resolveAdminLandingPath = async (session: AuthSession): Promise<string> => {
  const profile =
    (await getCurrentUserProfile(session)) ?? sanitizeProfileRecord(session.user);
  const isProfileComplete = hasCompletedRequiredProfile(profile);

  return resolvePostSignInPath({
    role: session.user.role,
    isProfileComplete,
  });
};

/**
 * 대시보드 진입 판정 — 레이아웃과 각 페이지가 같이 부른다.
 *
 * 레이아웃의 검사는 페이지 세그먼트의 렌더를 막지 못한다. 레이아웃만 검사하면 승인
 * 대기·프로필 미작성 사용자에게도 페이지 내용이 RSC 페이로드로 나간다. 조회는 모두
 * `cache()` 로 묶여 있어 여러 번 불러도 API 왕복은 늘지 않는다.
 */
const requireAdminPageAccess = async (): Promise<AuthSession> => {
  // 프로필 조회는 세션을 기다릴 필요가 없다(쿠키만 필요). 먼저 띄워 두면 세션
  // 왕복과 겹쳐서 대시보드 진입의 직렬 왕복이 하나 줄어든다.
  const currentUserRequest = getCurrentUserMe();
  const session = await requireSession();
  await currentUserRequest;
  const redirectPath = await resolveAdminLandingPath(session);

  if (redirectPath !== DASHBOARD_PATH) {
    redirect(redirectPath);
  }

  return session;
};

const requirePresidentAccess = async (
  redirectTo = DASHBOARD_PATH,
): Promise<AuthSession> => {
  const session = await requireAccess(canManageGenerations, redirectTo);
  await redirectIfProfileIncomplete(session);
  return session;
};

const requireGlobalUserManagementAccess = async (): Promise<AuthSession> => {
  const session = await requireSession(SIGN_IN_PATH);

  if (!canManageGlobalUsers(session)) {
    forbidden();
  }

  await redirectIfProfileIncomplete(session);
  return session;
};

export const serverAuthGuard = {
  getSession,
  getCurrentUserMe,
  requireSession,
  requireAccess,
  requireAdminPageAccess,
  requirePresidentAccess,
  requireGlobalUserManagementAccess,
  getCurrentUserProfile,
  redirectIfProfileIncomplete,
  resolveAdminLandingPath,
} as const;
