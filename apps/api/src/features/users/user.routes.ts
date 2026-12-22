import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import { z } from "../../shared/openapi/zod";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { AuditRepository } from "../audit/audit.model";
import { noContent, ok } from "../../shared/http/response";
import type { UserRepository } from "./user.model";
import { scheduleRemovedUploadCleanup } from "../../shared/http/schedule-upload-cleanup";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { parseBody } from "./user-request";
import { can } from "../../shared/authorization/policy";
import {
  dataResponse,
  errorResponses,
  jsonBody,
  noContentResponse,
} from "../../shared/openapi/responses";
import {
  ApiAdminUpdateUserSchema,
  ApiBulkUpdateUserRoleSchema,
  ApiMemberProfileUpdateSchema,
  ApiUserResourceHistoryQuerySchema,
  ApiUserResourceHistorySchema,
  ApiUserSchema,
} from "./user.contract";
import { ApiUserIdParamSchema } from "../../shared/openapi/common.contract";
import { AppError } from "../../shared/errors/AppError";
import { canReadAllUsers, sanitizeUserUrlFields } from "./user.policy";
import {
  bulkUpdateRole,
  deleteUser,
  getVisibleUser,
  listVisibleUsers,
  updateOwnProfile,
  updateUserAsAdmin,
  type UserServicePorts,
} from "./user.service";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type UserRouteDependencies = ActorDependencies & {
  getDataService: (c: Context<HonoAppEnv>) => UserRepository & AuditRepository;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

/**
 * 파일 정리는 참조를 확인하려고 콘텐츠 테이블을 모두 읽는다. 승인 전 회원도 자기 프로필을
 * 되풀이해 고칠 수 있으므로 회원별로 횟수를 제한한다. 넘치면 정리만 건너뛰며, 남은 파일은
 * 매일 도는 고아 정리가 지운다.
 */
const allowOwnUploadCleanup = async (
  c: Context<HonoAppEnv>,
): Promise<boolean> => {
  const limiter = c.env?.PROFILE_UPLOAD_RATE_LIMITER;
  if (!limiter) {
    return true;
  }
  const { success } = await limiter.limit({
    key: `profile-cleanup:${c.get("actor")?.id}`,
  });
  return success;
};

const updateUserRequestSchema = z
  .union([ApiAdminUpdateUserSchema, ApiMemberProfileUpdateSchema])
  .openapi("ApiUpdateUserRequest");

const listUsersRoute = createRoute({
  method: "get",
  path: "/api/users",
  tags: ["Users"],
  operationId: "listUsers",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(ApiUserSchema.array(), "사용자 목록/본인 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const getCurrentUserRoute = createRoute({
  method: "get",
  path: "/api/users/me",
  tags: ["Users"],
  operationId: "getCurrentUser",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(ApiUserSchema, "현재 로그인 사용자 조회 성공"),
    401: errorResponses[401],
    404: errorResponses[404],
  },
});

const getUserByIdRoute = createRoute({
  method: "get",
  path: "/api/users/{id}",
  tags: ["Users"],
  operationId: "getUserById",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiUserIdParamSchema,
  },
  responses: {
    200: dataResponse(ApiUserSchema, "사용자 상세 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const getUserResourceHistoryRoute = createRoute({
  method: "get",
  path: "/api/users/{id}/resource-history",
  tags: ["Users"],
  operationId: "getUserResourceHistory",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiUserIdParamSchema,
    query: ApiUserResourceHistoryQuerySchema,
  },
  responses: {
    200: dataResponse(
      ApiUserResourceHistorySchema,
      "사용자 리소스 이력 조회 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateUserRoute = createRoute({
  method: "patch",
  path: "/api/users/{id}",
  tags: ["Users"],
  operationId: "updateUser",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiUserIdParamSchema,
    body: jsonBody(updateUserRequestSchema, "사용자 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiUserSchema, "사용자 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteUserRoute = createRoute({
  method: "delete",
  path: "/api/users/{id}",
  tags: ["Users"],
  operationId: "deleteUser",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiUserIdParamSchema,
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const bulkUpdateUserRoleRoute = createRoute({
  method: "patch",
  path: "/api/users/bulk-role",
  tags: ["Users"],
  operationId: "bulkUpdateUserRole",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiBulkUpdateUserRoleSchema, "사용자 권한 일괄 변경 요청"),
  },
  responses: {
    200: dataResponse(ApiUserSchema.array(), "사용자 권한 일괄 변경 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

export const registerUserRoutes = (
  app: App,
  dependencies: UserRouteDependencies,
) => {
  const buildServicePorts = (c: Context<HonoAppEnv>): UserServicePorts => ({
    getData: () => dependencies.getDataService(c),
    scheduleUploadCleanup: (before, after) =>
      scheduleRemovedUploadCleanup(c, dependencies, before, after),
    scheduleOwnUploadCleanup: (before, after) =>
      scheduleRemovedUploadCleanup(
        c,
        {
          deleteUnreferencedUploads: async (context, keys) => {
            if (await allowOwnUploadCleanup(context)) {
              await dependencies.deleteUnreferencedUploads(context, keys);
            }
          },
        },
        before,
        after,
      ),
  });

  app.openapi(listUsersRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    return ok(c, await listVisibleUsers(buildServicePorts(c), actor));
  });

  app.openapi(getCurrentUserRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const data = await dependencies.getDataService(c).getUserById(actor.id);
    if (!data) {
      throw AppError.notFound();
    }

    return ok(c, sanitizeUserUrlFields(data));
  });

  app.openapi(getUserByIdRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const params = readValidated(c, "param", ApiUserIdParamSchema);

    return ok(c, await getVisibleUser(buildServicePorts(c), actor, params.id));
  });

  app.openapi(getUserResourceHistoryRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    if (!canReadAllUsers(actor.role)) {
      throw AppError.forbidden();
    }

    const params = readValidated(c, "param", ApiUserIdParamSchema);

    const query = readValidated(c, "query", ApiUserResourceHistoryQuerySchema);

    const dataService = dependencies.getDataService(c);
    const targetUser = await dataService.getUserById(params.id);
    if (!targetUser) {
      throw AppError.notFound();
    }

    const history = await dataService.listUserResourceHistory({
      userId: params.id,
      page: query.page,
      pageSize: query.pageSize,
      action: query.action,
    });
    return ok(c, history);
  });

  app.openapi(bulkUpdateUserRoleRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const body = readValidated(c, "json", ApiBulkUpdateUserRoleSchema);

    return ok(c, await bulkUpdateRole(buildServicePorts(c), actor, body));
  });

  app.openapi(updateUserRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const params = readValidated(c, "param", ApiUserIdParamSchema);

    const isSelf = actor.id === params.id;
    const isAdminLike = can(actor.role, "user", "update");
    const dataService = dependencies.getDataService(c);
    const ports: UserServicePorts = {
      ...buildServicePorts(c),
      getData: () => dataService,
    };

    if (isAdminLike) {
      // 라우트 계약은 admin/member 스키마의 union이라 여기서 역할에 맞는 쪽으로 한 번 더 좁힌다.
      const body = await parseBody(c, ApiAdminUpdateUserSchema);
      if (!body.success) {
        throw AppError.badRequest(body.message);
      }
      return ok(c, await updateUserAsAdmin(ports, actor, params.id, body.data));
    }

    // 사용자 관리 권한이 없는 역할(부장·회원 계열·미인증)은 본인 프로필 필드만 수정할 수 있다.
    // 부장도 대시보드 프로필 화면을 쓰므로 여기서 막으면 저장이 403으로 실패한다.
    if (isSelf) {
      const body = await parseBody(c, ApiMemberProfileUpdateSchema);
      if (!body.success) {
        throw AppError.badRequest(body.message);
      }
      return ok(c, await updateOwnProfile(ports, actor, params.id, body.data));
    }

    throw AppError.forbidden();
  });

  app.openapi(deleteUserRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const params = readValidated(c, "param", ApiUserIdParamSchema);

    await deleteUser(buildServicePorts(c), actor, params.id);
    return noContent(c);
  });
};
