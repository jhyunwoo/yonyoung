import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { AuditRepository } from "../audit/audit.model";
import type { AttachmentRepository } from "../attachments/attachment.model";
import { noContent, ok } from "../../shared/http/response";
import type { ActivityRepository } from "./activity.model";
import { scheduleRemovedUploadCleanup } from "../../shared/http/schedule-upload-cleanup";
import { AppError } from "../../shared/errors/AppError";
import {
  assertPermission,
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { withUpdatedByActor } from "../audit/audit.service";
import {
  createdResponse,
  dataResponse,
  errorResponses,
  jsonBody,
  noContentResponse,
} from "../../shared/openapi/responses";
import {
  ApiActivityImageSchema,
  ApiActivitySchema,
  ApiCreateActivityImageBatchSchema,
  ApiCreateActivityImageSchema,
  ApiCreateActivitySchema,
  ApiListActivitiesQuerySchema,
  ApiUpdateActivityImageBatchSchema,
  ApiUpdateActivityImageSchema,
  ApiUpdateActivitySchema,
} from "./activity.contract";
import {
  ApiIdParamSchema,
  ApiImageIdParamSchema,
} from "../../shared/openapi/common.contract";
import { sanitizeActivityDescriptionField } from "./activity.policy";
import {
  addActivityImage,
  addActivityImages,
  createActivity,
  deleteActivity,
  deleteActivityImage,
  updateActivity,
  updateActivityImage,
  updateActivityImages,
  type ActivityServicePorts,
} from "./activity.service";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type ActivityRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => ActivityRepository &
    AuditRepository &
    Pick<AttachmentRepository, "listAttachments">;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

const listActivitiesRoute = createRoute({
  method: "get",
  path: "/api/activities",
  tags: ["Activities"],
  operationId: "listActivities",
  security: [{ cookieAuth: [] }],
  request: {
    query: ApiListActivitiesQuerySchema,
  },
  responses: {
    200: dataResponse(ApiActivitySchema.array(), "활동 목록 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const createActivityRoute = createRoute({
  method: "post",
  path: "/api/activities",
  tags: ["Activities"],
  operationId: "createActivity",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiCreateActivitySchema, "활동 생성 요청"),
  },
  responses: {
    201: createdResponse(ApiActivitySchema, "활동 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getActivityByIdRoute = createRoute({
  method: "get",
  path: "/api/activities/{id}",
  tags: ["Activities"],
  operationId: "getActivityById",
  security: [{ cookieAuth: [] }],
  request: { params: ApiIdParamSchema },
  responses: {
    200: dataResponse(ApiActivitySchema, "활동 상세 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateActivityRoute = createRoute({
  method: "patch",
  path: "/api/activities/{id}",
  tags: ["Activities"],
  operationId: "updateActivity",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiUpdateActivitySchema, "활동 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiActivitySchema, "활동 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteActivityRoute = createRoute({
  method: "delete",
  path: "/api/activities/{id}",
  tags: ["Activities"],
  operationId: "deleteActivity",
  security: [{ cookieAuth: [] }],
  request: { params: ApiIdParamSchema },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const addActivityImageRoute = createRoute({
  method: "post",
  path: "/api/activities/{id}/images",
  tags: ["Activities"],
  operationId: "addActivityImage",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiCreateActivityImageSchema, "활동 이미지 추가 요청"),
  },
  responses: {
    201: createdResponse(ApiActivityImageSchema, "활동 이미지 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateActivityImageRoute = createRoute({
  method: "patch",
  path: "/api/activities/{id}/images/{imageId}",
  tags: ["Activities"],
  operationId: "updateActivityImage",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiImageIdParamSchema,
    body: jsonBody(ApiUpdateActivityImageSchema, "활동 이미지 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiActivityImageSchema, "활동 이미지 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const addActivityImagesBatchRoute = createRoute({
  method: "post",
  path: "/api/activities/{id}/images/batch",
  tags: ["Activities"],
  operationId: "addActivityImagesBatch",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(
      ApiCreateActivityImageBatchSchema,
      "활동 이미지 일괄 추가 요청",
    ),
  },
  responses: {
    201: createdResponse(
      ApiActivityImageSchema.array(),
      "활동 이미지 일괄 생성 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateActivityImagesBatchRoute = createRoute({
  method: "patch",
  path: "/api/activities/{id}/images/batch",
  tags: ["Activities"],
  operationId: "updateActivityImagesBatch",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(
      ApiUpdateActivityImageBatchSchema,
      "활동 이미지 일괄 수정 요청",
    ),
  },
  responses: {
    200: dataResponse(
      ApiActivityImageSchema.array(),
      "활동 이미지 일괄 수정 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteActivityImageRoute = createRoute({
  method: "delete",
  path: "/api/activities/{id}/images/{imageId}",
  tags: ["Activities"],
  operationId: "deleteActivityImage",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiImageIdParamSchema,
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});
export const registerActivityRoutes = (
  app: App,
  dependencies: ActivityRouteDependencies,
) => {
  const buildServicePorts = (c: Context<HonoAppEnv>): ActivityServicePorts => ({
    getData: () => dependencies.getDataService(c),
    scheduleUploadCleanup: (before, after) =>
      scheduleRemovedUploadCleanup(c, dependencies, before, after),
  });

  app.openapi(listActivitiesRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "read");

    const { generationId } = readValidated(
      c,
      "query",
      ApiListActivitiesQuerySchema,
    );

    const data = await dependencies
      .getDataService(c)
      .listActivities(generationId);
    return ok(c, data.map(sanitizeActivityDescriptionField));
  });

  app.openapi(createActivityRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "create");

    const input = readValidated(c, "json", ApiCreateActivitySchema);

    const data = await createActivity(buildServicePorts(c), actor, input);
    return ok(
      c,
      withUpdatedByActor(sanitizeActivityDescriptionField(data), actor),
      201,
    );
  });

  app.openapi(getActivityByIdRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "read");

    const { id } = readValidated(c, "param", ApiIdParamSchema);

    const data = await dependencies.getDataService(c).getActivityById(id);
    if (!data) {
      throw AppError.notFound();
    }
    return ok(c, sanitizeActivityDescriptionField(data));
  });

  app.openapi(updateActivityRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "update");

    const { id } = readValidated(c, "param", ApiIdParamSchema);
    const input = readValidated(c, "json", ApiUpdateActivitySchema);

    const data = await updateActivity(buildServicePorts(c), actor, id, input);
    return ok(
      c,
      withUpdatedByActor(sanitizeActivityDescriptionField(data), actor),
    );
  });

  app.openapi(deleteActivityRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "delete");

    const { id } = readValidated(c, "param", ApiIdParamSchema);

    await deleteActivity(buildServicePorts(c), actor, id);
    return noContent(c);
  });

  // 세부 이미지는 활동 본문 수정과 동일 권한으로 분리 관리한다.
  app.openapi(addActivityImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "update");

    const { id } = readValidated(c, "param", ApiIdParamSchema);
    const input = readValidated(c, "json", ApiCreateActivityImageSchema);

    const data = await addActivityImage(buildServicePorts(c), actor, id, input);
    return ok(c, data, 201);
  });

  app.openapi(addActivityImagesBatchRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "update");

    const { id } = readValidated(c, "param", ApiIdParamSchema);
    const input = readValidated(c, "json", ApiCreateActivityImageBatchSchema);

    const data = await addActivityImages(
      buildServicePorts(c),
      actor,
      id,
      input,
    );
    return ok(c, data, 201);
  });

  app.openapi(updateActivityImagesBatchRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "update");

    const { id } = readValidated(c, "param", ApiIdParamSchema);
    const input = readValidated(c, "json", ApiUpdateActivityImageBatchSchema);

    const data = await updateActivityImages(
      buildServicePorts(c),
      actor,
      id,
      input,
    );
    return ok(c, data);
  });

  app.openapi(updateActivityImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "update");

    const { id, imageId } = readValidated(c, "param", ApiImageIdParamSchema);
    const input = readValidated(c, "json", ApiUpdateActivityImageSchema);

    const data = await updateActivityImage(
      buildServicePorts(c),
      actor,
      id,
      imageId,
      input,
    );
    return ok(c, data);
  });

  app.openapi(deleteActivityImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "activity", "delete");

    const { id, imageId } = readValidated(c, "param", ApiImageIdParamSchema);

    await deleteActivityImage(buildServicePorts(c), actor, id, imageId);
    return noContent(c);
  });
};
