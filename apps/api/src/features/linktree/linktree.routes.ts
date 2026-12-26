import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { LinktreeRepository } from "./linktree.model";
import type { AuditRepository } from "../audit/audit.model";
import { noContent, ok } from "../../shared/http/response";
import {
  assertPermission,
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import {
  recordAuditLog,
  readChangedFields,
  withUpdatedByActor,
} from "../audit/audit.service";
import {
  createdResponse,
  dataResponse,
  errorResponses,
  jsonBody,
  noContentResponse,
} from "../../shared/openapi/responses";
import {
  ApiCreateLinktreeItemSchema,
  ApiCreateLinktreeSchema,
  ApiLinktreeItemSchema,
  ApiLinktreeSchema,
  ApiUpdateLinktreeItemSchema,
  ApiUpdateLinktreeSchema,
} from "./linktree.contract";
import {
  ApiIdParamSchema,
  ApiItemIdParamSchema,
} from "../../shared/openapi/common.contract";
import { AppError } from "../../shared/errors/AppError";
import { assertNoForeignUploadKeys } from "../../shared/storage/upload-cleanup";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 목록은 페이지 없이 전부 돌려주고 링크 45개마다 D1 조회가 늘어난다. 공개 링크 페이지가
 * 요청당 조회 한도에 걸려 멈추지 않게 전체 개수를 묶는다.
 */
const MAX_LINKTREES = 100;
const MAX_LINKTREE_ITEMS = 500;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type LinktreeRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => LinktreeRepository & AuditRepository;
};

const listLinktreesRoute = createRoute({
  method: "get",
  path: "/api/linktree",
  tags: ["Linktree"],
  operationId: "listLinktrees",
  security: [{ cookieAuth: [] }],
  responses: {
    200: dataResponse(ApiLinktreeSchema.array(), "링크트리 목록 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const createLinktreeRoute = createRoute({
  method: "post",
  path: "/api/linktree",
  tags: ["Linktree"],
  operationId: "createLinktree",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiCreateLinktreeSchema, "링크트리 생성 요청"),
  },
  responses: {
    201: createdResponse(ApiLinktreeSchema, "링크트리 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getLinktreeByIdRoute = createRoute({
  method: "get",
  path: "/api/linktree/{id}",
  tags: ["Linktree"],
  operationId: "getLinktreeById",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
  },
  responses: {
    200: dataResponse(ApiLinktreeSchema, "링크트리 상세 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateLinktreeRoute = createRoute({
  method: "patch",
  path: "/api/linktree/{id}",
  tags: ["Linktree"],
  operationId: "updateLinktree",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiUpdateLinktreeSchema, "링크트리 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiLinktreeSchema, "링크트리 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteLinktreeRoute = createRoute({
  method: "delete",
  path: "/api/linktree/{id}",
  tags: ["Linktree"],
  operationId: "deleteLinktree",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const addLinktreeItemRoute = createRoute({
  method: "post",
  path: "/api/linktree/{id}/items",
  tags: ["Linktree"],
  operationId: "addLinktreeItem",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiCreateLinktreeItemSchema, "링크트리 아이템 생성 요청"),
  },
  responses: {
    201: createdResponse(ApiLinktreeItemSchema, "링크트리 아이템 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateLinktreeItemRoute = createRoute({
  method: "patch",
  path: "/api/linktree/{id}/items/{itemId}",
  tags: ["Linktree"],
  operationId: "updateLinktreeItem",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiItemIdParamSchema,
    body: jsonBody(ApiUpdateLinktreeItemSchema, "링크트리 아이템 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiLinktreeItemSchema, "링크트리 아이템 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteLinktreeItemRoute = createRoute({
  method: "delete",
  path: "/api/linktree/{id}/items/{itemId}",
  tags: ["Linktree"],
  operationId: "deleteLinktreeItem",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiItemIdParamSchema,
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

export const registerLinktreeRoutes = (
  app: App,
  dependencies: LinktreeRouteDependencies,
) => {
  app.openapi(listLinktreesRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "read");

    const data = await dependencies.getDataService(c).listLinktrees();
    return ok(c, data);
  });

  app.openapi(createLinktreeRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "create");

    const body = readValidated(c, "json", ApiCreateLinktreeSchema);

    const dataService = dependencies.getDataService(c);
    if ((await dataService.listLinktrees()).length >= MAX_LINKTREES) {
      throw AppError.badRequest(
        `링크 모음은 ${MAX_LINKTREES}개까지 만들 수 있습니다.`,
      );
    }
    const data = await dataService.createLinktree(body);
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree",
      resourceId: data.id,
      action: "create",
      changedFields: readChangedFields(body, ["name"]),
    });
    return ok(c, withUpdatedByActor(data, actor), 201);
  });

  app.openapi(getLinktreeByIdRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "read");

    const params = readValidated(c, "param", ApiIdParamSchema);

    const data = await dependencies
      .getDataService(c)
      .getLinktreeById(params.id);
    if (!data) {
      throw AppError.notFound();
    }
    return ok(c, data);
  });

  app.openapi(updateLinktreeRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);
    const body = readValidated(c, "json", ApiUpdateLinktreeSchema);
    if (Object.keys(body).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    const dataService = dependencies.getDataService(c);
    const data = await dataService.updateLinktree(params.id, body);
    if (!data) {
      throw AppError.notFound();
    }
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree",
      resourceId: data.id,
      action: "update",
      changedFields: readChangedFields(body, ["updatedAt"]),
    });
    return ok(c, withUpdatedByActor(data, actor));
  });

  app.openapi(deleteLinktreeRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "delete");

    const params = readValidated(c, "param", ApiIdParamSchema);

    const dataService = dependencies.getDataService(c);
    const deleted = await dataService.deleteLinktree(params.id);
    if (!deleted) {
      throw AppError.notFound();
    }
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree",
      resourceId: params.id,
      action: "delete",
      changedFields: ["deletedAt"],
    });
    return noContent(c);
  });

  app.openapi(addLinktreeItemRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);
    const body = readValidated(c, "json", ApiCreateLinktreeItemSchema);
    await assertNoForeignUploadKeys(actor.id, [body.link]);

    const dataService = dependencies.getDataService(c);
    const itemCount = (await dataService.listLinktrees()).reduce(
      (total, linktree) => total + linktree.items.length,
      0,
    );
    if (itemCount >= MAX_LINKTREE_ITEMS) {
      throw AppError.badRequest(
        `링크는 모두 합쳐 ${MAX_LINKTREE_ITEMS}개까지 만들 수 있습니다.`,
      );
    }
    const data = await dataService.addLinktreeItem(params.id, body);
    if (!data) {
      throw AppError.notFound("링크트리를 찾을 수 없습니다.");
    }
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree_item",
      resourceId: data.id,
      action: "create",
      changedFields: readChangedFields(body, ["name", "link"]),
    });
    return ok(c, withUpdatedByActor(data, actor), 201);
  });

  app.openapi(updateLinktreeItemRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "update");

    const params = readValidated(c, "param", ApiItemIdParamSchema);
    const body = readValidated(c, "json", ApiUpdateLinktreeItemSchema);
    if (Object.keys(body).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    const dataService = dependencies.getDataService(c);
    await assertNoForeignUploadKeys(actor.id, [body.link], async () => {
      const linktree = await dataService.getLinktreeById(params.id);
      return [linktree?.items.find((item) => item.id === params.itemId)?.link];
    });
    const data = await dataService.updateLinktreeItem(
      params.id,
      params.itemId,
      body,
    );
    if (!data) {
      throw AppError.notFound("링크 아이템을 찾을 수 없습니다.");
    }
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree_item",
      resourceId: data.id,
      action: "update",
      changedFields: readChangedFields(body, ["updatedAt"]),
    });
    return ok(c, withUpdatedByActor(data, actor));
  });

  app.openapi(deleteLinktreeItemRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "linktree", "delete");

    const params = readValidated(c, "param", ApiItemIdParamSchema);

    const dataService = dependencies.getDataService(c);
    const deleted = await dataService.deleteLinktreeItem(
      params.id,
      params.itemId,
    );
    if (!deleted) {
      throw AppError.notFound("링크 아이템을 찾을 수 없습니다.");
    }
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "linktree_item",
      resourceId: params.itemId,
      action: "delete",
      changedFields: ["deletedAt"],
    });
    return noContent(c);
  });
};
