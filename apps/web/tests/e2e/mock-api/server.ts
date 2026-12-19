import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { URL } from "node:url";
import type {
  ApiActivity,
  ApiActivityImage,
  ApiAuditAction,
  ApiAuditLog,
  ApiExhibition,
  ApiExhibitionImage,
  ApiGeneration,
  ApiGenerationMemberSummary,
  ApiLinktree,
  ApiLinktreeItem,
  ApiRecruitingPlan,
  ApiUser,
  ApiUserResourceHistory,
} from "@yonyoung/contracts";
import { z } from "zod";
import {
  apiUpdateGraduationSnapInputSchema,
  type ApiGraduationSnap,
} from "@yonyoung/contracts/graduation-snap";
import {
  apiHomeHeroItemSchema,
  apiHomeHeroTypeSchema,
  validateHomeHeroInput,
} from "@yonyoung/contracts/site-settings";
import type { MockRole, MockSessionUser, MockState } from "./contracts";
import { createMockState, defaultRoleUserId } from "./seed";
import { handleAttachmentRoutes } from "./attachments-handlers";
import { handleMcpRoutes } from "./mcp-handlers";
import { reserveMockUpload, settleMockUpload } from "./upload-reservation-handlers";

const HOST = "127.0.0.1";
const PORT = Number(process.env.MOCK_API_PORT ?? "4010");
const DEFAULT_NAMESPACE = "default";
const ROLE_COOKIE_KEY = "mock_role";
const PROFILE_COOKIE_KEY = "mock_profile";
const WORKER_COOKIE_KEY = "mock_worker";

type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VERSION_CONFLICT"
  | "INTERNAL_ERROR";

const statesByNamespace = new Map<string, MockState>();

const now = (): number => Date.now();

const toApiRole = (role: MockRole): string | null => {
  switch (role) {
    case "guest":
      return null;
    case "member":
      return "regular_member";
    default:
      return role;
  }
};

const parseCookies = (request: IncomingMessage): Record<string, string> => {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) {
    return {};
  }

  const cookies: Record<string, string> = {};
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const [rawKey, ...rawValueParts] = pair.trim().split("=");
    if (!rawKey) {
      continue;
    }
    const rawValue = rawValueParts.join("=");
    cookies[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue ?? "");
  }
  return cookies;
};

const readRole = (request: IncomingMessage): MockRole => {
  const cookies = parseCookies(request);
  const headerRole = request.headers["x-mock-role"];
  const value = typeof headerRole === "string" ? headerRole : cookies[ROLE_COOKIE_KEY];

  switch (value) {
    case "guest":
    case "unverified":
    case "member":
    case "manager":
    case "vice_president":
    case "president":
      return value;
    default:
      return "guest";
  }
};

/**
 * 장애 주입: `mock_fail` 쿠키에 쉼표로 나열한 키의 관리자 읽기를 500으로 실패시킨다.
 * 웹 서버가 쿠키를 그대로 API에 전달하므로 서버 컴포넌트의 읽기 실패 화면을 검증할 수 있다.
 */
const readFailureKeys = (request: IncomingMessage): Set<string> =>
  new Set(
    (parseCookies(request).mock_fail ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter((value) => value.length > 0),
  );

const readProfileMode = (request: IncomingMessage): "complete" | "incomplete" => {
  const cookies = parseCookies(request);
  return cookies[PROFILE_COOKIE_KEY] === "incomplete" ? "incomplete" : "complete";
};

const readNamespace = (request: IncomingMessage, requestUrl: URL): string => {
  const queryNamespace = requestUrl.searchParams.get("namespace");
  if (queryNamespace && queryNamespace.trim().length > 0) {
    return queryNamespace.trim();
  }

  const cookies = parseCookies(request);
  const cookieNamespace = cookies[WORKER_COOKIE_KEY];
  if (cookieNamespace && cookieNamespace.trim().length > 0) {
    return cookieNamespace.trim();
  }

  const headerNamespace = request.headers["x-mock-worker"];
  if (typeof headerNamespace === "string" && headerNamespace.trim().length > 0) {
    return headerNamespace.trim();
  }

  return DEFAULT_NAMESPACE;
};

const getState = (namespace: string): MockState => {
  const current = statesByNamespace.get(namespace);
  if (current) {
    return current;
  }

  const created = createMockState();
  statesByNamespace.set(namespace, created);
  return created;
};

const resetState = (namespace: string): MockState => {
  const reset = createMockState();
  statesByNamespace.set(namespace, reset);
  return reset;
};

const setJsonHeaders = (response: ServerResponse, status: number): void => {
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("cache-control", "no-store");
};

const applyCorsHeaders = (request: IncomingMessage, response: ServerResponse): void => {
  const originHeader = request.headers.origin;
  const allowOrigin = typeof originHeader === "string" ? originHeader : "*";
  response.setHeader("access-control-allow-origin", allowOrigin);
  response.setHeader("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS");
  response.setHeader(
    "access-control-allow-headers",
    "content-type,accept,x-request-id,x-trace-id,x-mock-role,x-mock-worker,cookie",
  );
  response.setHeader("access-control-max-age", "600");
  response.setHeader("vary", "origin");
};

const sendJson = (response: ServerResponse, status: number, payload: unknown): void => {
  setJsonHeaders(response, status);
  response.end(JSON.stringify(payload));
};

const sendData = <T>(response: ServerResponse, data: T, status = 200): void => {
  sendJson(response, status, { data });
};

const sendError = (
  response: ServerResponse,
  status: number,
  code: ApiErrorCode,
  message: string,
): void => {
  sendJson(response, status, {
    error: {
      code,
      message,
      requestId: crypto.randomUUID(),
    },
  });
};

const readRequestBody = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }

  if (chunks.length === 0) {
    return null;
  }

  const raw = Buffer.concat(chunks).toString("utf-8");
  if (raw.trim().length === 0) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

const ensureArray = <T>(value: T[] | undefined | null): T[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value;
};

const findUserByRole = (state: MockState, role: MockRole): ApiUser | null => {
  if (role === "guest") {
    return null;
  }
  const userId = defaultRoleUserId[role];
  return state.users.find((user) => user.id === userId) ?? null;
};

const toSessionUser = (
  user: ApiUser,
  role: MockRole,
  profileMode: "complete" | "incomplete",
): MockSessionUser => {
  const sessionUser: MockSessionUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    familyName: user.familyName,
    givenName: user.givenName,
    college: user.college,
    department: user.department,
    studentNumber: user.studentNumber,
    phoneNumber: user.phoneNumber,
    collaborationAvailable: user.collaborationAvailable,
    personalLink: user.personalLink,
    role: toApiRole(role),
    generationId: user.generationId,
    generationIds: [...(user.generationIds ?? [])],
  };

  if (profileMode === "incomplete") {
    sessionUser.familyName = null;
    sessionUser.givenName = null;
    sessionUser.college = null;
    sessionUser.department = null;
    sessionUser.studentNumber = null;
    sessionUser.phoneNumber = null;
  }

  return sessionUser;
};

const requireAuthenticatedUser = (
  response: ServerResponse,
  state: MockState,
  role: MockRole,
): ApiUser | null => {
  const user = findUserByRole(state, role);
  if (!user) {
    sendError(response, 401, "UNAUTHORIZED", "Authentication required.");
    return null;
  }
  return user;
};

const requireWritableRole = (response: ServerResponse, role: MockRole): boolean => {
  if (role === "guest") {
    sendError(response, 401, "UNAUTHORIZED", "Authentication required.");
    return false;
  }

  if (role === "unverified") {
    sendError(response, 403, "FORBIDDEN", "Unverified users cannot mutate data.");
    return false;
  }

  return true;
};

/** 사이트 설정·졸업스냅처럼 회장/부회장만 읽고 쓰는 리소스. 실제 API와 같은 응답 코드를 낸다. */
const requireLeadershipRole = (response: ServerResponse, role: MockRole): boolean => {
  if (role === "guest") {
    sendError(response, 401, "UNAUTHORIZED", "Authentication required.");
    return false;
  }

  if (role !== "president" && role !== "vice_president") {
    sendError(response, 403, "FORBIDDEN", "권한이 없습니다.");
    return false;
  }

  return true;
};

// 실제 API처럼 홈 히어로 종류와 대상은 함께 보내야 하고, 활동일 때만 대상이, 전시일 때만
// 전시 목록이, 직접 고르기일 때만 직접 고르기 목록이 있다.
const homeHeroPatchSchema = z
  .object({
    homeHeroType: apiHomeHeroTypeSchema.optional(),
    homeHeroTargetId: z.string().nullable().optional(),
    homeHeroExhibitionIds: z.array(z.string()).optional(),
    homeHeroItems: z.array(apiHomeHeroItemSchema).optional(),
  })
  .superRefine(validateHomeHeroInput);

const withIncompleteProfileFields = (user: ApiUser): ApiUser => ({
  ...user,
  familyName: null,
  givenName: null,
  college: null,
  department: null,
  studentNumber: null,
  phoneNumber: null,
});

const parseIdSegments = (pathname: string): string[] =>
  pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

const normalizeRole = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  return value.trim();
};

const buildMemberSummary = (
  user: ApiUser,
  generationId: string,
): ApiGenerationMemberSummary => ({
  id: user.id,
  generationId,
  name: user.name,
  image: user.image,
  familyName: user.familyName,
  givenName: user.givenName,
  department: user.department,
  collaborationAvailable: user.collaborationAvailable,
  personalLink: user.personalLink,
  role: user.role,
});

const buildAuditActor = (user: ApiUser): NonNullable<ApiAuditLog["actor"]> => ({
  id: user.id,
  name: user.name,
  familyName: user.familyName,
  givenName: user.givenName,
  role: user.role,
});

const trackAudit = (
  state: MockState,
  input: {
    resourceType: ApiAuditLog["resourceType"];
    resourceId: string;
    action: ApiAuditAction;
    actor: ApiUser;
    changedFields: string[];
  },
): void => {
  state.auditLogs.unshift({
    id: `audit-${crypto.randomUUID()}`,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    action: input.action,
    actor: buildAuditActor(input.actor),
    changedFields: input.changedFields,
    createdAt: now(),
  });
};

const buildAdminDashboardStats = (
  state: MockState,
  generationSortOrder: number | null,
) => {
  const selectedGeneration =
    typeof generationSortOrder === "number"
      ? (state.generations.find((item) => item.sortOrder === generationSortOrder) ?? null)
      : (state.generations
          .slice()
          .sort((left, right) => right.sortOrder - left.sortOrder)[0] ?? null);

  const selectedGenerationId = selectedGeneration?.id ?? null;

  return {
    usersTotal: state.users.length,
    unverifiedUsersTotal: state.users.filter((user) => user.role === "unverified").length,
    generationsTotal: state.generations.length,
    selectedGenerationMembersTotal: selectedGenerationId
      ? state.users.filter((user) =>
          ensureArray(user.generationIds).includes(selectedGenerationId),
        ).length
      : 0,
    selectedGenerationActivitiesTotal: selectedGenerationId
      ? state.activities.filter(
          (activity) => activity.generationId === selectedGenerationId,
        ).length
      : 0,
    selectedGenerationExhibitionsTotal: selectedGenerationId
      ? state.exhibitions.filter(
          (exhibition) => exhibition.generationId === selectedGenerationId,
        ).length
      : 0,
    linktreeLinksTotal: state.linktrees.reduce(
      (total, linktree) => total + linktree.items.length,
      0,
    ),
    r2StorageUsedBytes: 1024 * 1024 * 127,
    r2StorageLimitBytes: 1024 * 1024 * 1024,
    r2StorageUsageAvailable: true,
  };
};

const buildUserHistory = (
  state: MockState,
  userId: string,
  input: {
    page: number;
    pageSize: number;
    action?: "create" | "update" | "delete";
  },
): ApiUserResourceHistory => {
  const filteredItems = state.auditLogs
    .filter((log) => log.actor?.id === userId)
    .filter((log) => (input.action ? log.action === input.action : true))
    .map((log) => ({
      id: log.id,
      resourceType:
        log.resourceType === "generation"
          ? "activity"
          : (log.resourceType as ApiUserResourceHistory["items"][number]["resourceType"]),
      resourceId: log.resourceId,
      resourceTitle: null,
      action: log.action,
      changedFields: [...log.changedFields],
      isDeleted: log.action === "delete",
      generationId: null,
      linktreeId: null,
      createdAt: log.createdAt,
    }))
    .sort((left, right) => right.createdAt - left.createdAt);
  const total = filteredItems.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / input.pageSize);
  const startIndex = (input.page - 1) * input.pageSize;

  return {
    items: filteredItems.slice(startIndex, startIndex + input.pageSize),
    page: input.page,
    pageSize: input.pageSize,
    total,
    totalPages,
  };
};

const readNumberQuery = (value: string | null): number | null => {
  if (!value) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const mapPublicPhotographers = (state: MockState) => {
  return state.generations
    .slice()
    .sort((left, right) => right.sortOrder - left.sortOrder)
    .map((generation) => ({
      id: generation.id,
      name: generation.name,
      sortOrder: generation.sortOrder,
      startDate: generation.startDate,
      endDate: generation.endDate,
      members: state.users
        .filter((user) => normalizeRole(user.role) !== "unverified")
        .filter((user) => ensureArray(user.generationIds).includes(generation.id))
        .map((user) => ({
          id: user.id,
          name: user.name,
          image: user.image,
          showcaseImageUrls: [...user.showcaseImageUrls],
          familyName: user.familyName,
          givenName: user.givenName,
          collaborationAvailable: user.collaborationAvailable,
          personalLink: user.personalLink,
          role: user.role,
          generationId: generation.id,
        })),
    }));
};

const createUploadPresign = (
  state: MockState,
  requestUrl: URL,
  body: Record<string, unknown> | null,
) => {
  const fileName = typeof body?.fileName === "string" ? body.fileName : "upload.bin";
  const contentType =
    typeof body?.contentType === "string" && body.contentType.length > 0
      ? body.contentType
      : "application/octet-stream";
  const fileSize = typeof body?.fileSize === "number" ? body.fileSize : 1;
  const prefix = requestUrl.pathname
    .replace(/^\/api\//, "")
    .replace(/\/presign\/.+$/, "")
    .replace(/\//g, "-");
  const objectKey = `${prefix}/${now()}-${crypto.randomUUID()}-${fileName}`;
  const uploadUrl = `http://${HOST}:${PORT}/__upload/${encodeURIComponent(objectKey)}`;
  const publicUrl = `https://cdn.mock.local/${objectKey}`;

  state.uploads[objectKey] = {
    objectKey,
    publicUrl,
    uploaded: false,
    contentType,
    fileSize,
  };

  return {
    uploadUrl,
    objectKey,
    publicUrl,
    requiredHeaders: {
      "Content-Type": contentType,
    },
  };
};

const upsertGeneration = (
  state: MockState,
  payload: Partial<ApiGeneration> & { id?: string },
  actorUser: ApiUser,
): ApiGeneration => {
  const id = payload.id ?? `gen-${crypto.randomUUID()}`;
  const existing = state.generations.find((generation) => generation.id === id);
  if (existing) {
    Object.assign(existing, {
      ...payload,
      id,
      updatedAt: now(),
      updatedBy: buildAuditActor(actorUser),
    });
    return existing;
  }

  const created: ApiGeneration = {
    id,
    name: payload.name ?? "신규 기수",
    sortOrder: typeof payload.sortOrder === "number" ? payload.sortOrder : 0,
    startDate: typeof payload.startDate === "number" ? payload.startDate : now(),
    endDate: typeof payload.endDate === "number" ? payload.endDate : now(),
    createdAt: now(),
    updatedAt: now(),
    updatedBy: buildAuditActor(actorUser),
  };
  state.generations.push(created);
  return created;
};

/*
  업스트림 API 호출 계측기.

  성능 회귀 테스트(tests/e2e/perf-*.spec.ts)와 `scripts/perf/measure.mjs` 가
  "네비게이션 1회당 API 왕복이 몇 번이었는지"를 확인하는 데 쓴다. 특히 대시보드
  세션 조회(`/api/auth/get-session`)가 프록시와 레이아웃에서 두 번 나가던 회귀를
  잡는 것이 목적이라, 요청 수는 반드시 서버 쪽에서 세야 한다 — 브라우저에서는
  서버→API 호출이 보이지 않는다.
*/
type UpstreamCounts = Record<string, number>;

const upstreamCountsByNamespace = new Map<string, UpstreamCounts>();

const countUpstreamRequest = (
  namespace: string,
  method: string,
  pathname: string,
): void => {
  const counts = upstreamCountsByNamespace.get(namespace) ?? {};
  const key = `${method} ${pathname}`;
  counts[key] = (counts[key] ?? 0) + 1;
  upstreamCountsByNamespace.set(namespace, counts);
};

const server = createServer((request, response) => {
  void handleRequest(request, response);
});

const handleRequest = async (
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> => {
  try {
    const method = request.method ?? "GET";
    const requestUrl = new URL(request.url ?? "/", `http://${HOST}:${PORT}`);
    const pathname = requestUrl.pathname;
    const namespace = readNamespace(request, requestUrl);
    applyCorsHeaders(request, response);

    if (method === "OPTIONS") {
      response.statusCode = 204;
      response.end();
      return;
    }

    if (pathname === "/__test/health") {
      sendJson(response, 200, { ok: true, namespace });
      return;
    }

    if (pathname === "/__test/upstream-requests" && method === "GET") {
      sendJson(response, 200, {
        namespace,
        counts: upstreamCountsByNamespace.get(namespace) ?? {},
      });
      return;
    }

    if (pathname === "/__test/upstream-requests" && method === "DELETE") {
      upstreamCountsByNamespace.delete(namespace);
      sendJson(response, 200, { namespace, counts: {} });
      return;
    }

    if (pathname.startsWith("/api/")) {
      countUpstreamRequest(namespace, method, pathname);
    }

    if (pathname === "/__test/reset" && method === "POST") {
      upstreamCountsByNamespace.delete(namespace);
      const state = resetState(namespace);
      sendJson(response, 200, {
        ok: true,
        namespace,
        users: state.users.length,
      });
      return;
    }

    if (pathname === "/__test/state" && method === "GET") {
      const state = getState(namespace);
      sendData(response, structuredClone(state));
      return;
    }

    if (pathname.startsWith("/__upload/") && method === "PUT") {
      const state = getState(namespace);
      const objectKey = decodeURIComponent(pathname.replace("/__upload/", ""));
      const target = state.uploads[objectKey];
      if (!target) {
        sendError(response, 404, "NOT_FOUND", "Upload key not found.");
        return;
      }

      await readRequestBody(request);
      target.uploaded = true;
      response.statusCode = 200;
      response.end();
      return;
    }

    const segments = parseIdSegments(pathname);
    if (segments[0] !== "api") {
      sendError(response, 404, "NOT_FOUND", "Route not found.");
      return;
    }

    const role = readRole(request);
    const profileMode = readProfileMode(request);
    const state = getState(namespace);
    const body = (await readRequestBody(request)) as Record<string, unknown> | null;

    if (pathname === "/api/auth/get-session" && method === "GET") {
      const user = findUserByRole(state, role);
      if (!user) {
        sendError(response, 401, "UNAUTHORIZED", "No active session.");
        return;
      }

      sendJson(response, 200, {
        session: {
          id: `session-${user.id}`,
          userId: user.id,
          token: `mock-token-${user.id}`,
          expiresAt: new Date(now() + 1000 * 60 * 60 * 24 * 7).toISOString(),
        },
        user: toSessionUser(user, role, profileMode),
      });
      return;
    }

    // 실제 API처럼 웹 프록시가 넘긴 x-forwarded-sec-fetch-mode가 navigate일 때만 302로 보내고,
    // 나머지는 Better Auth처럼 {"redirect":true} JSON을 돌려준다.
    if (pathname === "/api/auth/oauth2/authorize" && method === "GET") {
      const signed = new URLSearchParams(requestUrl.searchParams);
      signed.set("exp", String(Math.floor(now() / 1000) + 600));
      for (const name of [...new Set(signed.keys())].sort()) {
        signed.append("ba_param", name);
      }
      signed.append("ba_param", "ba_param");
      signed.set("sig", "mock-sig");
      const location = `/auth/sign-in?${signed.toString()}`;
      if (request.headers["x-forwarded-sec-fetch-mode"] === "navigate") {
        response.statusCode = 302;
        response.setHeader("location", location);
        response.end();
        return;
      }
      sendJson(response, 200, { redirect: true, url: location });
      return;
    }

    if (pathname === "/api/auth/sign-in/social" && method === "POST") {
      sendJson(response, 200, {
        url: "https://accounts.google.com/o/oauth2/v2/auth?mock=1",
        redirect: false,
      });
      return;
    }

    if (pathname === "/api/public/page-views" && method === "POST") {
      sendJson(response, 200, { ok: true });
      return;
    }

    if (pathname === "/api/public/page-views/engagement" && method === "POST") {
      sendJson(response, 200, { ok: true });
      return;
    }

    // 첨부파일 라우트 (공개 목록 + 관리자 CRUD) — 별도 모듈에서 처리
    if (
      handleAttachmentRoutes({
        pathname,
        method,
        requestUrl,
        body,
        response,
        state,
        role,
        sendData,
        sendError,
      })
    ) {
      return;
    }

    if (
      handleMcpRoutes({
        pathname,
        method,
        response,
        role,
        namespace,
        sendData,
        sendError,
      })
    ) {
      return;
    }

    if (segments[1] === "public") {
      if (pathname === "/api/public/activities" && method === "GET") {
        sendData(response, state.activities);
        return;
      }
      if (segments[2] === "public") {
        sendError(response, 404, "NOT_FOUND", "Route not found.");
        return;
      }
      if (pathname.startsWith("/api/public/activities/") && method === "GET") {
        const activityId = decodeURIComponent(segments[3] ?? "");
        const activity = state.activities.find((item) => item.id === activityId);
        if (!activity) {
          sendError(response, 404, "NOT_FOUND", "Activity not found.");
          return;
        }
        sendData(response, activity);
        return;
      }
      if (pathname === "/api/public/exhibitions" && method === "GET") {
        sendData(response, state.exhibitions);
        return;
      }
      if (pathname.startsWith("/api/public/exhibitions/") && method === "GET") {
        const exhibitionId = decodeURIComponent(segments[3] ?? "");
        const exhibition = state.exhibitions.find((item) => item.id === exhibitionId);
        if (!exhibition) {
          sendError(response, 404, "NOT_FOUND", "Exhibition not found.");
          return;
        }
        sendData(response, exhibition);
        return;
      }
      if (pathname === "/api/public/generations" && method === "GET") {
        sendData(response, state.generations);
        return;
      }
      if (pathname === "/api/public/linktree" && method === "GET") {
        sendData(response, state.linktrees);
        return;
      }
      if (pathname === "/api/public/recruiting-plan/current" && method === "GET") {
        sendData(response, state.recruitingPlan);
        return;
      }
      if (pathname === "/api/public/site-settings" && method === "GET") {
        sendData(response, state.siteSettings);
        return;
      }
      if (pathname === "/api/public/graduation-snap" && method === "GET") {
        sendData(response, state.graduationSnap);
        return;
      }
      if (pathname === "/api/public/photographers" && method === "GET") {
        sendData(response, mapPublicPhotographers(state));
        return;
      }

      sendError(response, 404, "NOT_FOUND", "Public route not found.");
      return;
    }

    if (pathname.includes("/presign/") && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const reservationId = reserveMockUpload(state);
      if (!reservationId) {
        sendError(
          response,
          409,
          "CONFLICT",
          "동시에 예약할 수 있는 업로드 수 또는 용량을 초과했습니다.",
        );
        return;
      }
      sendData(response, {
        ...createUploadPresign(state, requestUrl, body),
        reservationId,
      });
      return;
    }

    if (pathname === "/api/uploads/settle" && method === "POST") {
      settleMockUpload(state, body?.reservationId);
      response.statusCode = 204;
      response.end();
      return;
    }

    const actorUser = requireAuthenticatedUser(response, state, role);
    if (!actorUser) {
      return;
    }

    // Users
    if (pathname === "/api/users/me" && method === "GET") {
      const shouldMaskProfile = profileMode === "incomplete";
      sendData(
        response,
        shouldMaskProfile ? withIncompleteProfileFields(actorUser) : actorUser,
      );
      return;
    }

    if (pathname === "/api/users" && method === "GET") {
      sendData(response, state.users);
      return;
    }

    if (pathname === "/api/users/bulk-role" && method === "PATCH") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const userIds = ensureArray(body?.userIds as string[]);
      const nextRole = normalizeRole(body?.role);
      if (!nextRole) {
        sendError(response, 400, "BAD_REQUEST", "Invalid role payload.");
        return;
      }

      const updatedUsers: ApiUser[] = [];
      for (const userId of userIds) {
        const user = state.users.find((item) => item.id === userId);
        if (!user) {
          continue;
        }
        user.role = nextRole;
        user.updatedAt = now();
        user.updatedBy = buildAuditActor(actorUser);
        updatedUsers.push(user);
      }
      trackAudit(state, {
        resourceType: "user",
        resourceId: userIds.join(","),
        action: "update",
        actor: actorUser,
        changedFields: ["role"],
      });
      sendData(response, updatedUsers);
      return;
    }

    if (segments[1] === "users" && segments[2]) {
      const userId = decodeURIComponent(segments[2]);
      const user = state.users.find((item) => item.id === userId);

      if (!user) {
        sendError(response, 404, "NOT_FOUND", "User not found.");
        return;
      }

      if (
        (segments[3] === "history" || segments[3] === "resource-history") &&
        method === "GET"
      ) {
        const page = Math.max(
          1,
          readNumberQuery(requestUrl.searchParams.get("page")) ?? 1,
        );
        const pageSize = Math.max(
          1,
          Math.min(100, readNumberQuery(requestUrl.searchParams.get("pageSize")) ?? 10),
        );
        const actionParam = requestUrl.searchParams.get("action");
        const action =
          actionParam === "create" || actionParam === "update" || actionParam === "delete"
            ? actionParam
            : undefined;
        sendData(response, buildUserHistory(state, userId, { page, pageSize, action }));
        return;
      }

      if (method === "GET") {
        const shouldMaskProfile =
          profileMode === "incomplete" && actorUser.id === user.id;
        sendData(response, shouldMaskProfile ? withIncompleteProfileFields(user) : user);
        return;
      }

      if (method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }

        const patch = body ?? {};
        Object.assign(user, patch, {
          updatedAt: now(),
          updatedBy: buildAuditActor(actorUser),
        });
        if (Array.isArray(patch.generationIds) && patch.generationIds.length > 0) {
          user.generationIds = [...patch.generationIds] as string[];
          user.generationId = (patch.generationIds[0] as string | undefined) ?? null;
        }
        trackAudit(state, {
          resourceType: "user",
          resourceId: user.id,
          action: "update",
          actor: actorUser,
          changedFields: Object.keys(patch),
        });
        sendData(response, user);
        return;
      }

      if (method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        state.users = state.users.filter((item) => item.id !== userId);
        trackAudit(state, {
          resourceType: "user",
          resourceId: userId,
          action: "delete",
          actor: actorUser,
          changedFields: ["deleted"],
        });
        sendData(response, null);
        return;
      }
    }

    // Generations
    if (pathname === "/api/generations" && method === "GET") {
      sendData(response, state.generations);
      return;
    }
    if (pathname === "/api/generations/reorder" && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const items = Array.isArray(body?.items)
        ? (body.items as Array<{ id?: unknown; sortOrder?: unknown }>)
        : [];
      for (const item of items) {
        const target = state.generations.find((generation) => generation.id === item.id);
        if (target && typeof item.sortOrder === "number") {
          target.sortOrder = item.sortOrder;
          target.updatedAt = now();
          target.updatedBy = buildAuditActor(actorUser);
        }
      }
      sendData(response, state.generations);
      return;
    }
    if (pathname === "/api/generations" && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const created = upsertGeneration(
        state,
        {
          name: typeof body?.name === "string" ? body.name : "신규 기수",
          sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
          startDate: typeof body?.startDate === "number" ? body.startDate : now(),
          endDate: typeof body?.endDate === "number" ? body.endDate : now(),
        },
        actorUser,
      );
      trackAudit(state, {
        resourceType: "generation",
        resourceId: created.id,
        action: "create",
        actor: actorUser,
        changedFields: ["name", "sortOrder", "startDate", "endDate"],
      });
      sendData(response, created);
      return;
    }

    if (segments[1] === "generations" && segments[2]) {
      const generationId = decodeURIComponent(segments[2]);
      const generation = state.generations.find((item) => item.id === generationId);

      if (!generation) {
        sendError(response, 404, "NOT_FOUND", "Generation not found.");
        return;
      }

      if (!segments[3] && method === "GET") {
        sendData(response, generation);
        return;
      }

      if (!segments[3] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        Object.assign(generation, body ?? {}, {
          updatedAt: now(),
          updatedBy: buildAuditActor(actorUser),
        });
        trackAudit(state, {
          resourceType: "generation",
          resourceId: generation.id,
          action: "update",
          actor: actorUser,
          changedFields: Object.keys(body ?? {}),
        });
        sendData(response, generation);
        return;
      }

      if (!segments[3] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        state.generations = state.generations.filter((item) => item.id !== generationId);
        trackAudit(state, {
          resourceType: "generation",
          resourceId: generationId,
          action: "delete",
          actor: actorUser,
          changedFields: ["deleted"],
        });
        sendData(response, null);
        return;
      }

      if (segments[3] === "members" && method === "GET") {
        const members = state.users
          .filter((user) => ensureArray(user.generationIds).includes(generationId))
          .map((user) => buildMemberSummary(user, generationId));
        sendData(response, members);
        return;
      }
    }

    // Activities
    if (pathname === "/api/activities" && method === "GET") {
      const generationId = requestUrl.searchParams.get("generationId");
      const activities = generationId
        ? state.activities.filter((item) => item.generationId === generationId)
        : state.activities;
      sendData(response, activities);
      return;
    }
    if (pathname === "/api/activities" && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const created: ApiActivity = {
        id: `act-${crypto.randomUUID()}`,
        title: typeof body?.title === "string" ? body.title : "신규 활동",
        description: typeof body?.description === "string" ? body.description : "",
        startDate: typeof body?.startDate === "number" ? body.startDate : now(),
        endDate: typeof body?.endDate === "number" ? body.endDate : now(),
        coverImageUrl:
          typeof body?.coverImageUrl === "string"
            ? body.coverImageUrl
            : "https://images.mock.local/activities/new-cover.jpg",
        generationId:
          typeof body?.generationId === "string"
            ? body.generationId
            : (state.generations[0]?.id ?? "gen-59"),
        createdAt: now(),
        updatedAt: now(),
        updatedBy: buildAuditActor(actorUser),
        detailImages: [],
      };
      state.activities.unshift(created);
      trackAudit(state, {
        resourceType: "activity",
        resourceId: created.id,
        action: "create",
        actor: actorUser,
        changedFields: ["title", "description", "generationId"],
      });
      sendData(response, created);
      return;
    }

    if (segments[1] === "activities" && segments[2]) {
      const activityId = decodeURIComponent(segments[2]);
      const activity = state.activities.find((item) => item.id === activityId);
      if (!activity) {
        sendError(response, 404, "NOT_FOUND", "Activity not found.");
        return;
      }

      if (!segments[3] && method === "GET") {
        sendData(response, activity);
        return;
      }

      if (!segments[3] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        Object.assign(activity, body ?? {}, {
          updatedAt: now(),
          updatedBy: buildAuditActor(actorUser),
        });
        trackAudit(state, {
          resourceType: "activity",
          resourceId: activity.id,
          action: "update",
          actor: actorUser,
          changedFields: Object.keys(body ?? {}),
        });
        sendData(response, activity);
        return;
      }

      if (!segments[3] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        state.activities = state.activities.filter((item) => item.id !== activityId);
        trackAudit(state, {
          resourceType: "activity",
          resourceId: activityId,
          action: "delete",
          actor: actorUser,
          changedFields: ["deleted"],
        });
        sendData(response, null);
        return;
      }

      if (segments[3] === "images" && !segments[4] && method === "POST") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const created: ApiActivityImage = {
          id: `act-image-${crypto.randomUUID()}`,
          activityId,
          imageUrl:
            typeof body?.imageUrl === "string"
              ? body.imageUrl
              : "https://images.mock.local/activities/new-detail.jpg",
          sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
          width: typeof body?.width === "number" ? body.width : null,
          height: typeof body?.height === "number" ? body.height : null,
          createdAt: now(),
          updatedAt: now(),
        };
        activity.detailImages.push(created);
        sendData(response, created);
        return;
      }

      if (segments[3] === "images" && segments[4] === "batch" && method === "POST") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const payload = ensureArray(body as Record<string, unknown>[]);
        const created = payload.map((entry, index) => {
          const image: ApiActivityImage = {
            id: `act-image-${crypto.randomUUID()}`,
            activityId,
            imageUrl:
              typeof entry.imageUrl === "string"
                ? entry.imageUrl
                : `https://images.mock.local/activities/new-batch-${index + 1}.jpg`,
            sortOrder: typeof entry.sortOrder === "number" ? entry.sortOrder : index,
            width: typeof entry.width === "number" ? entry.width : null,
            height: typeof entry.height === "number" ? entry.height : null,
            createdAt: now(),
            updatedAt: now(),
          };
          activity.detailImages.push(image);
          return image;
        });
        sendData(response, created);
        return;
      }

      if (segments[3] === "images" && segments[4] === "batch" && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const payload = ensureArray(body as Record<string, unknown>[]);
        for (const entry of payload) {
          const imageId = typeof entry.imageId === "string" ? entry.imageId : "";
          const currentImage = activity.detailImages.find((item) => item.id === imageId);
          if (!currentImage) {
            continue;
          }
          if (typeof entry.imageUrl === "string") {
            currentImage.imageUrl = entry.imageUrl;
          }
          if (typeof entry.sortOrder === "number") {
            currentImage.sortOrder = entry.sortOrder;
          }
          currentImage.updatedAt = now();
        }
        activity.detailImages.sort((left, right) => left.sortOrder - right.sortOrder);
        sendData(response, activity.detailImages);
        return;
      }

      if (segments[3] === "images" && segments[4] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const imageId = decodeURIComponent(segments[4]);
        const image = activity.detailImages.find((item) => item.id === imageId);
        if (!image) {
          sendError(response, 404, "NOT_FOUND", "Activity image not found.");
          return;
        }
        if (typeof body?.imageUrl === "string") {
          image.imageUrl = body.imageUrl;
        }
        if (typeof body?.sortOrder === "number") {
          image.sortOrder = body.sortOrder;
        }
        image.updatedAt = now();
        sendData(response, image);
        return;
      }

      if (segments[3] === "images" && segments[4] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const imageId = decodeURIComponent(segments[4]);
        activity.detailImages = activity.detailImages.filter(
          (item) => item.id !== imageId,
        );
        sendData(response, null);
        return;
      }
    }

    // Exhibitions
    if (pathname === "/api/exhibitions" && method === "GET") {
      const generationId = requestUrl.searchParams.get("generationId");
      const exhibitions = generationId
        ? state.exhibitions.filter((item) => item.generationId === generationId)
        : state.exhibitions;
      sendData(response, exhibitions);
      return;
    }

    if (pathname === "/api/exhibitions" && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const created: ApiExhibition = {
        id: `exh-${crypto.randomUUID()}`,
        title: typeof body?.title === "string" ? body.title : "신규 전시",
        startDate: typeof body?.startDate === "number" ? body.startDate : now(),
        endDate: typeof body?.endDate === "number" ? body.endDate : now(),
        generationId:
          typeof body?.generationId === "string"
            ? body.generationId
            : (state.generations[0]?.id ?? "gen-59"),
        place: typeof body?.place === "string" ? body.place : "장소 미정",
        placeAddress:
          typeof body?.placeAddress === "string" && body.placeAddress.trim()
            ? body.placeAddress.trim()
            : null,
        coverImageUrl:
          typeof body?.coverImageUrl === "string"
            ? body.coverImageUrl
            : "https://images.mock.local/exhibitions/new-cover.jpg",
        description: typeof body?.description === "string" ? body.description : "",
        createdAt: now(),
        updatedAt: now(),
        updatedBy: buildAuditActor(actorUser),
        detailImages: [],
      };
      state.exhibitions.unshift(created);
      trackAudit(state, {
        resourceType: "exhibition",
        resourceId: created.id,
        action: "create",
        actor: actorUser,
        changedFields: ["title", "generationId", "place"],
      });
      sendData(response, created);
      return;
    }

    if (segments[1] === "exhibitions" && segments[2]) {
      const exhibitionId = decodeURIComponent(segments[2]);
      const exhibition = state.exhibitions.find((item) => item.id === exhibitionId);
      if (!exhibition) {
        sendError(response, 404, "NOT_FOUND", "Exhibition not found.");
        return;
      }

      if (!segments[3] && method === "GET") {
        sendData(response, exhibition);
        return;
      }

      if (!segments[3] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        Object.assign(exhibition, body ?? {}, {
          updatedAt: now(),
          updatedBy: buildAuditActor(actorUser),
        });
        trackAudit(state, {
          resourceType: "exhibition",
          resourceId: exhibition.id,
          action: "update",
          actor: actorUser,
          changedFields: Object.keys(body ?? {}),
        });
        sendData(response, exhibition);
        return;
      }

      if (!segments[3] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        state.exhibitions = state.exhibitions.filter((item) => item.id !== exhibitionId);
        trackAudit(state, {
          resourceType: "exhibition",
          resourceId: exhibitionId,
          action: "delete",
          actor: actorUser,
          changedFields: ["deleted"],
        });
        sendData(response, null);
        return;
      }

      if (segments[3] === "images" && !segments[4] && method === "POST") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const created: ApiExhibitionImage = {
          id: `exh-image-${crypto.randomUUID()}`,
          exhibitionId,
          imageUrl:
            typeof body?.imageUrl === "string"
              ? body.imageUrl
              : "https://images.mock.local/exhibitions/new-detail.jpg",
          sortOrder: typeof body?.sortOrder === "number" ? body.sortOrder : 0,
          width: typeof body?.width === "number" ? body.width : null,
          height: typeof body?.height === "number" ? body.height : null,
          createdAt: now(),
          updatedAt: now(),
        };
        exhibition.detailImages.push(created);
        sendData(response, created);
        return;
      }

      if (segments[3] === "images" && segments[4] === "batch" && method === "POST") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const payload = ensureArray(body as Record<string, unknown>[]);
        const created = payload.map((entry, index) => {
          const image: ApiExhibitionImage = {
            id: `exh-image-${crypto.randomUUID()}`,
            exhibitionId,
            imageUrl:
              typeof entry.imageUrl === "string"
                ? entry.imageUrl
                : `https://images.mock.local/exhibitions/new-batch-${index + 1}.jpg`,
            sortOrder: typeof entry.sortOrder === "number" ? entry.sortOrder : index,
            width: typeof entry.width === "number" ? entry.width : null,
            height: typeof entry.height === "number" ? entry.height : null,
            createdAt: now(),
            updatedAt: now(),
          };
          exhibition.detailImages.push(image);
          return image;
        });
        sendData(response, created);
        return;
      }

      if (segments[3] === "images" && segments[4] === "batch" && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const payload = ensureArray(body as Record<string, unknown>[]);
        for (const entry of payload) {
          const imageId = typeof entry.imageId === "string" ? entry.imageId : "";
          const image = exhibition.detailImages.find((item) => item.id === imageId);
          if (!image) {
            continue;
          }
          if (typeof entry.imageUrl === "string") {
            image.imageUrl = entry.imageUrl;
          }
          if (typeof entry.sortOrder === "number") {
            image.sortOrder = entry.sortOrder;
          }
          image.updatedAt = now();
        }
        exhibition.detailImages.sort((left, right) => left.sortOrder - right.sortOrder);
        sendData(response, exhibition.detailImages);
        return;
      }

      if (segments[3] === "images" && segments[4] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const imageId = decodeURIComponent(segments[4]);
        const image = exhibition.detailImages.find((item) => item.id === imageId);
        if (!image) {
          sendError(response, 404, "NOT_FOUND", "Exhibition image not found.");
          return;
        }
        if (typeof body?.imageUrl === "string") {
          image.imageUrl = body.imageUrl;
        }
        if (typeof body?.sortOrder === "number") {
          image.sortOrder = body.sortOrder;
        }
        image.updatedAt = now();
        sendData(response, image);
        return;
      }

      if (segments[3] === "images" && segments[4] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const imageId = decodeURIComponent(segments[4]);
        exhibition.detailImages = exhibition.detailImages.filter(
          (item) => item.id !== imageId,
        );
        sendData(response, null);
        return;
      }
    }

    // Linktree
    if (pathname === "/api/linktree" && method === "GET") {
      sendData(response, state.linktrees);
      return;
    }

    if (pathname === "/api/linktree" && method === "POST") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const created: ApiLinktree = {
        id: `linktree-${crypto.randomUUID()}`,
        name: typeof body?.name === "string" ? body.name : "신규 링크 그룹",
        createdAt: now(),
        updatedAt: now(),
        updatedBy: buildAuditActor(actorUser),
        items: [],
      };
      state.linktrees.unshift(created);
      trackAudit(state, {
        resourceType: "linktree",
        resourceId: created.id,
        action: "create",
        actor: actorUser,
        changedFields: ["name"],
      });
      sendData(response, created);
      return;
    }

    if (segments[1] === "linktree" && segments[2]) {
      const linktreeId = decodeURIComponent(segments[2]);
      const linktree = state.linktrees.find((item) => item.id === linktreeId);
      if (!linktree) {
        sendError(response, 404, "NOT_FOUND", "Linktree not found.");
        return;
      }

      if (!segments[3] && method === "GET") {
        sendData(response, linktree);
        return;
      }

      if (!segments[3] && method === "PATCH") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        if (typeof body?.name === "string") {
          linktree.name = body.name;
        }
        linktree.updatedAt = now();
        linktree.updatedBy = buildAuditActor(actorUser);
        trackAudit(state, {
          resourceType: "linktree",
          resourceId: linktree.id,
          action: "update",
          actor: actorUser,
          changedFields: Object.keys(body ?? {}),
        });
        sendData(response, linktree);
        return;
      }

      if (!segments[3] && method === "DELETE") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        state.linktrees = state.linktrees.filter((item) => item.id !== linktreeId);
        trackAudit(state, {
          resourceType: "linktree",
          resourceId: linktreeId,
          action: "delete",
          actor: actorUser,
          changedFields: ["deleted"],
        });
        sendData(response, null);
        return;
      }

      if (segments[3] === "items" && !segments[4] && method === "POST") {
        if (!requireWritableRole(response, role)) {
          return;
        }
        const created: ApiLinktreeItem = {
          id: `linktree-item-${crypto.randomUUID()}`,
          linktreeId,
          name: typeof body?.name === "string" ? body.name : "신규 링크",
          link:
            typeof body?.link === "string" ? body.link : "https://example.com/new-link",
          createdAt: now(),
          updatedAt: now(),
          updatedBy: buildAuditActor(actorUser),
        };
        linktree.items.push(created);
        linktree.updatedAt = now();
        sendData(response, created);
        return;
      }

      if (segments[3] === "items" && segments[4]) {
        const itemId = decodeURIComponent(segments[4]);
        const item = linktree.items.find((entry) => entry.id === itemId);
        if (!item) {
          sendError(response, 404, "NOT_FOUND", "Linktree item not found.");
          return;
        }

        if (method === "PATCH") {
          if (!requireWritableRole(response, role)) {
            return;
          }
          if (typeof body?.name === "string") {
            item.name = body.name;
          }
          if (typeof body?.link === "string") {
            item.link = body.link;
          }
          item.updatedAt = now();
          item.updatedBy = buildAuditActor(actorUser);
          linktree.updatedAt = now();
          sendData(response, item);
          return;
        }

        if (method === "DELETE") {
          if (!requireWritableRole(response, role)) {
            return;
          }
          linktree.items = linktree.items.filter((entry) => entry.id !== itemId);
          linktree.updatedAt = now();
          sendData(response, null);
          return;
        }
      }
    }

    // Site settings
    if (pathname === "/api/site-settings" && method === "GET") {
      if (readFailureKeys(request).has("site-settings")) {
        sendError(response, 500, "INTERNAL_ERROR", "Injected site settings failure.");
        return;
      }
      sendData(response, state.siteSettings);
      return;
    }

    if (pathname === "/api/site-settings" && method === "PATCH") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const heroCheck = homeHeroPatchSchema.safeParse(body ?? {});
      if (!heroCheck.success) {
        sendError(
          response,
          400,
          "BAD_REQUEST",
          heroCheck.error.issues[0]?.message ?? "Invalid home hero input.",
        );
        return;
      }
      Object.assign(state.siteSettings, body ?? {});
      // 실제 API처럼 그 목록을 쓰지 않는 종류로 바꾸면 전시 목록·직접 고르기 목록을 비운다.
      if (heroCheck.data.homeHeroType !== undefined) {
        state.siteSettings.homeHeroExhibitionIds =
          heroCheck.data.homeHeroType === "exhibition"
            ? (heroCheck.data.homeHeroExhibitionIds ?? [])
            : [];
        state.siteSettings.homeHeroItems =
          heroCheck.data.homeHeroType === "custom"
            ? (heroCheck.data.homeHeroItems ?? [])
            : [];
      }
      sendData(response, state.siteSettings);
      return;
    }

    // Graduation snap
    if (pathname === "/api/graduation-snap" && method === "GET") {
      if (!requireLeadershipRole(response, role)) {
        return;
      }
      sendData(response, state.graduationSnap);
      return;
    }

    if (pathname === "/api/graduation-snap" && method === "PATCH") {
      if (!requireLeadershipRole(response, role)) {
        return;
      }
      const parsed = apiUpdateGraduationSnapInputSchema.safeParse(body ?? {});
      if (!parsed.success) {
        sendError(
          response,
          400,
          "BAD_REQUEST",
          parsed.error.issues[0]?.message ?? "Invalid graduation snap input.",
        );
        return;
      }
      // 실제 API처럼 측정하지 못한 사진 크기와 빈 뱃지는 null로 저장한다.
      const toImage = (image: {
        imageUrl: string;
        width?: number | null;
        height?: number | null;
      }) => ({
        imageUrl: image.imageUrl,
        width: image.width ?? null,
        height: image.height ?? null,
      });
      const {
        expectedVersion,
        posterImage,
        featureImage,
        packages,
        portfolioImages,
        ...rest
      } = parsed.data;
      if (Object.keys(parsed.data).length === 1) {
        sendError(
          response,
          400,
          "BAD_REQUEST",
          "수정할 필드를 하나 이상 전달해야 합니다.",
        );
        return;
      }
      // 실제 API처럼 편집을 시작한 뒤 다른 사람이 저장했으면 거절한다.
      if (expectedVersion !== state.graduationSnap.version) {
        sendError(
          response,
          409,
          "VERSION_CONFLICT",
          "다른 관리자가 먼저 저장했습니다. 새로고침한 뒤 다시 저장해 주세요.",
        );
        return;
      }
      const next: ApiGraduationSnap = {
        ...state.graduationSnap,
        ...rest,
        version: expectedVersion + 1,
      };
      if (posterImage !== undefined) {
        next.posterImage = posterImage ? toImage(posterImage) : null;
      }
      if (featureImage !== undefined) {
        next.featureImage = featureImage ? toImage(featureImage) : null;
      }
      if (packages !== undefined) {
        next.packages = packages.map((item) => ({ ...item, badge: item.badge || null }));
      }
      if (portfolioImages !== undefined) {
        next.portfolioImages = portfolioImages.map(toImage);
      }
      state.graduationSnap = next;
      sendData(response, next);
      return;
    }

    // Recruiting plan
    if (pathname === "/api/recruiting-plan/current" && method === "GET") {
      sendData(response, state.recruitingPlan);
      return;
    }

    if (pathname === "/api/recruiting-plan/current" && method === "PATCH") {
      if (!requireWritableRole(response, role)) {
        return;
      }
      const nextPlan: ApiRecruitingPlan = {
        year: new Date().getFullYear(),
        title:
          typeof body?.title === "string"
            ? body.title
            : (state.recruitingPlan?.title ?? ""),
        content:
          typeof body?.content === "string"
            ? body.content
            : (state.recruitingPlan?.content ?? ""),
        promotionImageUrls: ensureArray(body?.promotionImageUrls as string[]),
        recruitmentStartAt:
          typeof body?.recruitmentStartAt === "number"
            ? body.recruitmentStartAt
            : (state.recruitingPlan?.recruitmentStartAt ?? now()),
        recruitmentEndAt:
          typeof body?.recruitmentEndAt === "number"
            ? body.recruitmentEndAt
            : (state.recruitingPlan?.recruitmentEndAt ?? now()),
        createdAt: state.recruitingPlan?.createdAt ?? now(),
        updatedAt: now(),
      };
      state.recruitingPlan = nextPlan;
      sendData(response, nextPlan);
      return;
    }

    // Page view stats
    if (pathname === "/api/admin/page-views/dashboard" && method === "GET") {
      sendData(response, {
        today: {
          count: 150,
          prevCount: 120,
        },
        thisWeek: {
          count: 850,
          prevCount: 780,
        },
        dailyTrend: [
          { date: "2026-05-10", count: 110 },
          { date: "2026-05-11", count: 130 },
          { date: "2026-05-12", count: 120 },
        ],
      });
      return;
    }

    // 요청한 기간을 그대로 돌려줘 화면 URL → API 쿼리 연결을 검증할 수 있게 한다.
    if (pathname === "/api/admin/page-views/analytics" && method === "GET") {
      const from = requestUrl.searchParams.get("from") ?? "2026-05-01";
      const to = requestUrl.searchParams.get("to") ?? "2026-05-03";
      const granularity = requestUrl.searchParams.get("granularity") ?? "day";
      sendData(response, {
        range: { from, to, days: 3, granularity },
        previousRange: { from: "2026-04-28", to: "2026-04-30" },
        summary: {
          totalViews: 360,
          prevTotalViews: 300,
          dailyAverage: 120,
          peak: { date: to, count: 130 },
          entries: 90,
          prevEntries: 0,
        },
        trend: [
          { bucket: from, views: 110, prevViews: 90 },
          { bucket: "mock-mid", views: 120, prevViews: 100 },
          { bucket: to, views: 130, prevViews: 110 },
        ],
        byPageType: [
          { pageType: "home", views: 200 },
          { pageType: "activity", views: 160 },
        ],
        topActivities: [{ resourceId: "act-1", title: "목 활동", views: 160 }],
        topExhibitions: [],
        weekdays: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          averageViews: weekday + 0.5,
        })),
        referrers: [
          { host: "direct", entries: 60 },
          { host: "instagram.com", entries: 30 },
        ],
        devices: [
          { device: "mobile", entries: 70 },
          { device: "desktop", entries: 20 },
        ],
        entriesTrackedSince: "2026-04-01",
      });
      return;
    }

    // 요청한 기간·필터를 그대로 돌려줘 화면 URL → API 쿼리 연결을 검증할 수 있게 한다.
    if (pathname === "/api/admin/page-views/insights" && method === "GET") {
      const from = requestUrl.searchParams.get("from") ?? "2026-05-01";
      const to = requestUrl.searchParams.get("to") ?? "2026-05-03";
      const granularity = requestUrl.searchParams.get("granularity") ?? "day";
      const segmented = ["audience", "device", "referrer", "landing"].some((key) =>
        requestUrl.searchParams.has(key),
      );
      const core = {
        views: 360,
        visitors: 120,
        sessions: 150,
        pagesPerSession: 2.4,
        avgSessionMs: 95_000,
        bounceRate: 0.42,
      };
      sendData(response, {
        range: { from, to, days: 3, granularity },
        previousRange: { from: "2026-04-28", to: "2026-04-30" },
        eventsTrackedSince: "2026-05-02",
        segmented,
        // 이 종료일이면 읽기 상한에 걸린 응답을 흉내 낸다.
        truncated: to === "2026-05-04",
        summary: {
          ...core,
          unmeasuredSessions: 12,
          newVisitors: 80,
          returningVisitors: 40,
          prev: {
            ...core,
            views: 300,
            visitors: 100,
            sessions: 130,
            bounceRate: 0.5,
          },
        },
        trend: [
          {
            bucket: from,
            views: 110,
            visitors: 0,
            sessions: 0,
            avgSessionMs: 0,
            newVisitors: 0,
            returningVisitors: 0,
            prevViews: 90,
            prevVisitors: 0,
            prevSessions: 0,
            prevAvgSessionMs: 0,
            collected: false,
          },
          {
            bucket: "2026-05-02",
            views: 120,
            visitors: 60,
            sessions: 75,
            avgSessionMs: 90_000,
            newVisitors: 40,
            returningVisitors: 20,
            prevViews: 100,
            prevVisitors: 50,
            prevSessions: 65,
            prevAvgSessionMs: 80_000,
            collected: true,
          },
          {
            bucket: to,
            views: 130,
            visitors: 60,
            sessions: 75,
            avgSessionMs: 100_000,
            newVisitors: 40,
            returningVisitors: 20,
            prevViews: 110,
            prevVisitors: 50,
            prevSessions: 65,
            prevAvgSessionMs: 85_000,
            collected: true,
          },
        ],
        hourly: Array.from({ length: 168 }, (_, index) => ({
          weekday: Math.floor(index / 24),
          hour: index % 24,
          views: index % 24 >= 9 && index % 24 <= 22 ? (index % 7) + 1 : 0,
        })),
        referrerFlow: [
          { referrer: "direct", landing: "home", sessions: 70 },
          { referrer: "google.com", landing: "activity", sessions: 50 },
          { referrer: "instagram.com", landing: "exhibition", sessions: 30 },
        ],
        pathFlow: [
          { step: 1, from: "home", to: "activity", sessions: 40 },
          { step: 1, from: "home", to: "exit", sessions: 30 },
          { step: 1, from: "activity", to: "exit", sessions: 50 },
          { step: 2, from: "activity", to: "exhibition", sessions: 15 },
          { step: 2, from: "activity", to: "exit", sessions: 25 },
        ],
        content: [
          {
            pageType: "activity",
            resourceId: "act-1",
            title: "목 활동",
            views: 160,
            visitors: 70,
            avgEngagedMs: 120_000,
            entries: 50,
            bounceRate: 0.4,
          },
          {
            pageType: "home",
            resourceId: "home",
            title: null,
            views: 200,
            visitors: 100,
            avgEngagedMs: 30_000,
            entries: 70,
            bounceRate: 0.43,
          },
        ],
        devices: [
          { device: "mobile", sessions: 100 },
          { device: "desktop", sessions: 45 },
          { device: "tablet", sessions: 5 },
        ],
        audience: { member: 20, external: 130 },
        depth: [
          { bucket: "1", sessions: 63 },
          { bucket: "2", sessions: 40 },
          { bucket: "3", sessions: 25 },
          { bucket: "4", sessions: 12 },
          { bucket: "5+", sessions: 10 },
        ],
        duration: [
          { bucket: "<10s", sessions: 30 },
          { bucket: "10-30s", sessions: 25 },
          { bucket: "30s-1m", sessions: 30 },
          { bucket: "1-3m", sessions: 35 },
          { bucket: "3-10m", sessions: 15 },
          { bucket: "10m+", sessions: 3 },
        ],
        cohorts: [
          {
            week: "2026-04-27",
            size: 50,
            retention: [0.3, 0.2, null, null, null, null, null, null],
          },
          // 진한 단계(4·5)의 글자 대비를 테마별로 검사하려고 높은 재방문율을 둔다.
          {
            week: "2026-05-04",
            size: 20,
            retention: [0.9, 0.7, null, null, null, null, null, null],
          },
        ],
        referrerOptions: ["direct", "google.com", "instagram.com"],
      });
      return;
    }

    // Admin dashboard stats
    if (pathname === "/api/admin/dashboard" && method === "GET") {
      const generationSortOrder = readNumberQuery(
        requestUrl.searchParams.get("generationSortOrder"),
      );
      sendData(response, buildAdminDashboardStats(state, generationSortOrder));
      return;
    }

    // Audit
    if (segments[1] === "audit" && segments[2] && segments[3] && method === "GET") {
      const resourceType = decodeURIComponent(segments[2]);
      const resourceId = decodeURIComponent(segments[3]);
      const limit = Math.max(
        1,
        Math.min(200, Number(requestUrl.searchParams.get("limit") ?? "20")),
      );
      const logs = state.auditLogs
        .filter(
          (log) => log.resourceType === resourceType && log.resourceId === resourceId,
        )
        .slice(0, limit);
      sendData(response, logs);
      return;
    }

    sendError(response, 404, "NOT_FOUND", `Unhandled route: ${method} ${pathname}`);
  } catch (error) {
    sendError(
      response,
      500,
      "INTERNAL_ERROR",
      error instanceof Error ? error.message : "Unknown server error",
    );
  }
};

server.listen(PORT, HOST, () => {
  console.log(`[mock-api] listening on http://${HOST}:${PORT}`);
});
