import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import {
  assertDateRangeAfterPatch,
  isOneSidedDateRangePatch,
} from "../../shared/validation/date-range";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { AuditRepository } from "../audit/audit.model";
import { noContent, ok } from "../../shared/http/response";
import type {
  ExhibitionRepository,
  ExhibitionEntity,
} from "./exhibition.model";
import { scheduleRemovedUploadCleanup } from "../../shared/http/removed-upload-cleanup";
import { readBeforeUploadCleanup } from "../../shared/storage/upload-cleanup";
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
  ApiCreateExhibitionImageBatchSchema,
  ApiCreateExhibitionImageSchema,
  ApiCreateExhibitionSchema,
  ApiExhibitionImageSchema,
  ApiExhibitionSchema,
  ApiListExhibitionsQuerySchema,
  ApiUpdateExhibitionImageBatchSchema,
  ApiUpdateExhibitionImageSchema,
  ApiUpdateExhibitionSchema,
} from "./exhibition.contract";
import {
  ApiIdParamSchema,
  ApiImageIdParamSchema,
} from "../../shared/openapi/common.contract";
import {
  hasMeaningfulRichTextHtml,
  sanitizeRichTextHtml,
} from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type ExhibitionRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => ExhibitionRepository & AuditRepository;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

/** 전시가 담고 있는 업로드 주소(커버·본문·세부 이미지). 지워진 파일을 찾는 데 쓴다. */
const readExhibitionUploadValues = (
  exhibition: Pick<
    ExhibitionEntity,
    "coverImageUrl" | "description" | "detailImages"
  > | null,
): unknown[] =>
  exhibition
    ? [
        exhibition.coverImageUrl,
        exhibition.description,
        exhibition.detailImages.map((image) => image.imageUrl),
      ]
    : [];

const sanitizeExhibitionDescriptionField = <T extends { description: string }>(
  exhibition: T,
): T => ({
  ...exhibition,
  description: sanitizeRichTextHtml(exhibition.description),
});

const listExhibitionsRoute = createRoute({
  method: "get",
  path: "/api/exhibitions",
  tags: ["Exhibitions"],
  operationId: "listExhibitions",
  security: [{ cookieAuth: [] }],
  request: {
    query: ApiListExhibitionsQuerySchema,
  },
  responses: {
    200: dataResponse(ApiExhibitionSchema.array(), "전시 목록 조회 성공"),
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const createExhibitionRoute = createRoute({
  method: "post",
  path: "/api/exhibitions",
  tags: ["Exhibitions"],
  operationId: "createExhibition",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiCreateExhibitionSchema, "전시 생성 요청"),
  },
  responses: {
    201: createdResponse(ApiExhibitionSchema, "전시 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const getExhibitionByIdRoute = createRoute({
  method: "get",
  path: "/api/exhibitions/{id}",
  tags: ["Exhibitions"],
  operationId: "getExhibitionById",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
  },
  responses: {
    200: dataResponse(ApiExhibitionSchema, "전시 상세 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateExhibitionRoute = createRoute({
  method: "patch",
  path: "/api/exhibitions/{id}",
  tags: ["Exhibitions"],
  operationId: "updateExhibition",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiUpdateExhibitionSchema, "전시 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiExhibitionSchema, "전시 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteExhibitionRoute = createRoute({
  method: "delete",
  path: "/api/exhibitions/{id}",
  tags: ["Exhibitions"],
  operationId: "deleteExhibition",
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

const addExhibitionImageRoute = createRoute({
  method: "post",
  path: "/api/exhibitions/{id}/images",
  tags: ["Exhibitions"],
  operationId: "addExhibitionImage",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiCreateExhibitionImageSchema, "전시 이미지 추가 요청"),
  },
  responses: {
    201: createdResponse(ApiExhibitionImageSchema, "전시 이미지 생성 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateExhibitionImageRoute = createRoute({
  method: "patch",
  path: "/api/exhibitions/{id}/images/{imageId}",
  tags: ["Exhibitions"],
  operationId: "updateExhibitionImage",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiImageIdParamSchema,
    body: jsonBody(ApiUpdateExhibitionImageSchema, "전시 이미지 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiExhibitionImageSchema, "전시 이미지 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const addExhibitionImagesBatchRoute = createRoute({
  method: "post",
  path: "/api/exhibitions/{id}/images/batch",
  tags: ["Exhibitions"],
  operationId: "addExhibitionImagesBatch",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(
      ApiCreateExhibitionImageBatchSchema,
      "전시 이미지 일괄 추가 요청",
    ),
  },
  responses: {
    201: createdResponse(
      ApiExhibitionImageSchema.array(),
      "전시 이미지 일괄 생성 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateExhibitionImagesBatchRoute = createRoute({
  method: "patch",
  path: "/api/exhibitions/{id}/images/batch",
  tags: ["Exhibitions"],
  operationId: "updateExhibitionImagesBatch",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(
      ApiUpdateExhibitionImageBatchSchema,
      "전시 이미지 일괄 수정 요청",
    ),
  },
  responses: {
    200: dataResponse(
      ApiExhibitionImageSchema.array(),
      "전시 이미지 일괄 수정 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteExhibitionImageRoute = createRoute({
  method: "delete",
  path: "/api/exhibitions/{id}/images/{imageId}",
  tags: ["Exhibitions"],
  operationId: "deleteExhibitionImage",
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

export const registerExhibitionRoutes = (
  app: App,
  dependencies: ExhibitionRouteDependencies,
) => {
  app.openapi(listExhibitionsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "read");

    const query = readValidated(c, "query", ApiListExhibitionsQuerySchema);

    const data = await dependencies
      .getDataService(c)
      .listExhibitions(query.generationId);
    return ok(c, data.map(sanitizeExhibitionDescriptionField));
  });

  app.openapi(createExhibitionRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "create");

    const body = readValidated(c, "json", ApiCreateExhibitionSchema);

    const sanitizedDescription = sanitizeRichTextHtml(body.description);
    if (!hasMeaningfulRichTextHtml(sanitizedDescription)) {
      throw AppError.badRequest("전시 설명은 비워둘 수 없습니다.");
    }

    const data = await dependencies.getDataService(c).createExhibition({
      ...body,
      description: sanitizedDescription,
    });

    const dataService = dependencies.getDataService(c);
    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: data.id,
      action: "create",
      changedFields: readChangedFields(body, [
        "title",
        "startDate",
        "endDate",
        "generationId",
        "place",
        "placeAddress",
        "coverImageUrl",
        "description",
      ]),
    });

    return ok(
      c,
      withUpdatedByActor(sanitizeExhibitionDescriptionField(data), actor),
      201,
    );
  });

  app.openapi(getExhibitionByIdRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "read");

    const params = readValidated(c, "param", ApiIdParamSchema);

    const data = await dependencies
      .getDataService(c)
      .getExhibitionById(params.id);
    if (!data) {
      throw AppError.notFound();
    }
    return ok(c, sanitizeExhibitionDescriptionField(data));
  });

  app.openapi(updateExhibitionRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);

    const body = readValidated(c, "json", ApiUpdateExhibitionSchema);
    const nextBody = { ...body };
    if (nextBody.description !== undefined) {
      const sanitizedDescription = sanitizeRichTextHtml(nextBody.description);
      if (!hasMeaningfulRichTextHtml(sanitizedDescription)) {
        throw AppError.badRequest("전시 설명은 비워둘 수 없습니다.");
      }
      nextBody.description = sanitizedDescription;
    }

    if (Object.keys(nextBody).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    if (isOneSidedDateRangePatch(nextBody)) {
      const stored = await dependencies
        .getDataService(c)
        .getExhibitionById(params.id);
      if (!stored) {
        throw AppError.notFound();
      }
      assertDateRangeAfterPatch(
        stored,
        nextBody,
        "전시 종료 시각은 시작 시각보다 빠를 수 없습니다.",
      );
    }

    const dataService = dependencies.getDataService(c);
    const before =
      nextBody.coverImageUrl !== undefined || nextBody.description !== undefined
        ? await readBeforeUploadCleanup(() =>
            dataService.getExhibitionById(params.id),
          )
        : null;
    const data = await dataService.updateExhibition(params.id, nextBody);
    if (!data) {
      throw AppError.notFound();
    }
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readExhibitionUploadValues(before),
      readExhibitionUploadValues(data),
    );

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: data.id,
      action: "update",
      changedFields: readChangedFields(nextBody, ["updatedAt"]),
    });

    return ok(
      c,
      withUpdatedByActor(sanitizeExhibitionDescriptionField(data), actor),
    );
  });

  app.openapi(deleteExhibitionRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "delete");

    const params = readValidated(c, "param", ApiIdParamSchema);

    const dataService = dependencies.getDataService(c);
    const before = await readBeforeUploadCleanup(() =>
      dataService.getExhibitionById(params.id),
    );
    const deleted = await dataService.deleteExhibition(params.id);
    if (!deleted) {
      throw AppError.notFound();
    }
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readExhibitionUploadValues(before),
    );

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "delete",
      changedFields: ["deletedAt"],
    });

    return noContent(c);
  });

  // 전시 세부 이미지도 별도 엔드포인트로 분리해 부분 수정이 가능하도록 한다.
  app.openapi(addExhibitionImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);
    const body = readValidated(c, "json", ApiCreateExhibitionImageSchema);

    const dataService = dependencies.getDataService(c);
    const data = await dataService.addExhibitionImage(params.id, body);
    if (!data) {
      throw AppError.notFound("전시를 찾을 수 없습니다.");
    }

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "update",
      changedFields: ["detailImages"],
    });

    return ok(c, data, 201);
  });

  app.openapi(addExhibitionImagesBatchRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);
    const body = readValidated(c, "json", ApiCreateExhibitionImageBatchSchema);

    const dataService = dependencies.getDataService(c);
    const data = await dataService.addExhibitionImages(params.id, body);
    if (!data) {
      throw AppError.notFound("전시를 찾을 수 없습니다.");
    }

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "update",
      changedFields: ["detailImages"],
    });

    return ok(c, data, 201);
  });

  app.openapi(updateExhibitionImagesBatchRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiIdParamSchema);
    const body = readValidated(c, "json", ApiUpdateExhibitionImageBatchSchema);

    const dataService = dependencies.getDataService(c);
    const before = body.some((item) => item.imageUrl !== undefined)
      ? await readBeforeUploadCleanup(() =>
          dataService.getExhibitionById(params.id),
        )
      : null;
    const data = await dataService.updateExhibitionImages(params.id, body);
    if (!data) {
      throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
    }
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readExhibitionUploadValues(before),
    );

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "update",
      changedFields: ["detailImages"],
    });

    return ok(c, data);
  });

  app.openapi(updateExhibitionImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiImageIdParamSchema);
    const body = readValidated(c, "json", ApiUpdateExhibitionImageSchema);
    if (Object.keys(body).length === 0) {
      throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
    }

    const dataService = dependencies.getDataService(c);
    const before =
      body.imageUrl !== undefined
        ? await readBeforeUploadCleanup(() =>
            dataService.getExhibitionById(params.id),
          )
        : null;
    const data = await dataService.updateExhibitionImage(
      params.id,
      params.imageId,
      body,
    );
    if (!data) {
      throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
    }
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readExhibitionUploadValues(before),
    );

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "update",
      changedFields: ["detailImages"],
    });

    return ok(c, data);
  });

  app.openapi(deleteExhibitionImageRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    assertPermission(actor, "exhibition", "update");

    const params = readValidated(c, "param", ApiImageIdParamSchema);

    const dataService = dependencies.getDataService(c);
    const before = await readBeforeUploadCleanup(() =>
      dataService.getExhibitionById(params.id),
    );
    const deleted = await dataService.deleteExhibitionImage(
      params.id,
      params.imageId,
    );
    if (!deleted) {
      throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
    }
    await scheduleRemovedUploadCleanup(
      c,
      dependencies,
      readExhibitionUploadValues(before),
    );

    await recordAuditLog({
      dataService,
      actor: actor,
      resourceType: "exhibition",
      resourceId: params.id,
      action: "update",
      changedFields: ["detailImages"],
    });

    return noContent(c);
  });
};
