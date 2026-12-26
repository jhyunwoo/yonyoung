import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../../shared/env/bindings";
import type { Context } from "hono";
import type { AuditRepository } from "../audit/audit.model";
import type { ActivityRepository } from "../activities/activity.model";
import type { AppBindings } from "../../shared/env/bindings";
import { noContent, ok } from "../../shared/http/response";
import {
  assertPermission,
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import { respondWithPublicCache } from "../../shared/http/public-cache";
import { scheduleRemovedUploadCleanup } from "../../shared/http/schedule-upload-cleanup";
import type { AttachmentRepository, AttachmentScope } from "./attachment.model";
import {
  parseManagedFileUrl,
  policyResourceByScope,
} from "./attachment.policy";
import {
  createAttachment,
  deleteAttachment,
  listPublicAttachments,
  updateAttachment,
  type AttachmentServicePorts,
} from "./attachment.service";
import {
  resolvePublicObjectBaseOrigin,
  resolvePublicObjectSigningSecrets,
  verifySignedPublicObjectSignature,
} from "../../shared/storage/public-object-signature";
import {
  dataResponse,
  createdResponse,
  errorResponses,
  jsonBody,
  noContentResponse,
} from "../../shared/openapi/responses";
import {
  ApiAttachmentListQuerySchema,
  ApiAttachmentSchema,
  ApiCreateAttachmentSchema,
  ApiUpdateAttachmentSchema,
} from "./attachment.contract";
import { ApiIdParamSchema } from "../../shared/openapi/common.contract";

type App = OpenAPIHono<HonoAppEnv>;

/**
 * 이 feature 가 실제로 쓰는 것만 선언한다.
 * 애플리케이션 전체 dependency bag 을 받으면 무엇에 의존하는지 파일을 다 읽어야 알 수 있다.
 */
export type AttachmentRouteDependencies = ActorDependencies & {
  getDataService: (
    c: Context<HonoAppEnv>,
  ) => AttachmentRepository &
    AuditRepository &
    Pick<ActivityRepository, "getActivityById">;
  deleteUnreferencedUploads: (
    c: Context<HonoAppEnv>,
    keys: readonly string[],
  ) => Promise<void>;
};

/**
 * fileUrl이 유효한 공개 미디어 URL이며 해당 scope의 file 슬롯 objectKey를
 * 가리키는지 검증한다. actorId를 전달한 생성 경로에서는 발급 대상 사용자도 검증한다.
 * 경로·슬롯 규칙은 policy가, origin과 서명은 환경 값이 필요해 여기서 본다.
 */
const verifyManagedFileUrl = async (
  env: AppBindings,
  fileUrl: string,
  context: { scope: AttachmentScope; actorId?: string },
): Promise<boolean> => {
  const managed = parseManagedFileUrl(fileUrl, context.scope, context.actorId);
  if (!managed) {
    return false;
  }

  const expectedOrigin = resolvePublicObjectBaseOrigin(env);
  if (!expectedOrigin || managed.origin !== expectedOrigin) {
    return false;
  }

  const signingSecrets = resolvePublicObjectSigningSecrets(env);
  if (signingSecrets.length === 0) {
    return false;
  }

  return verifySignedPublicObjectSignature({
    objectKey: managed.objectKey,
    signature: managed.signature,
    signingSecrets,
  });
};

const listAttachmentsRoute = createRoute({
  method: "get",
  path: "/api/attachments",
  tags: ["Attachments"],
  operationId: "listAttachments",
  security: [{ cookieAuth: [] }],
  request: {
    query: ApiAttachmentListQuerySchema,
  },
  responses: {
    200: dataResponse(ApiAttachmentSchema.array(), "첨부파일 목록 조회 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
  },
});

const createAttachmentRoute = createRoute({
  method: "post",
  path: "/api/attachments",
  tags: ["Attachments"],
  operationId: "createAttachment",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiCreateAttachmentSchema, "첨부파일 등록 요청"),
  },
  responses: {
    201: createdResponse(ApiAttachmentSchema, "첨부파일 등록 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const updateAttachmentRoute = createRoute({
  method: "patch",
  path: "/api/attachments/{id}",
  tags: ["Attachments"],
  operationId: "updateAttachment",
  security: [{ cookieAuth: [] }],
  request: {
    params: ApiIdParamSchema,
    body: jsonBody(ApiUpdateAttachmentSchema, "첨부파일 수정 요청"),
  },
  responses: {
    200: dataResponse(ApiAttachmentSchema, "첨부파일 수정 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    404: errorResponses[404],
  },
});

const deleteAttachmentRoute = createRoute({
  method: "delete",
  path: "/api/attachments/{id}",
  tags: ["Attachments"],
  operationId: "deleteAttachment",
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

const listPublicAttachmentsRoute = createRoute({
  method: "get",
  path: "/api/public/attachments",
  tags: ["Public"],
  operationId: "listPublicAttachments",
  request: {
    query: ApiAttachmentListQuerySchema,
  },
  responses: {
    200: dataResponse(
      ApiAttachmentSchema.array(),
      "공개 첨부파일 목록 조회 성공",
    ),
    400: errorResponses[400],
  },
});

export const registerAttachmentRoutes = (
  app: App,
  dependencies: AttachmentRouteDependencies,
) => {
  const buildServicePorts = (
    c: Context<HonoAppEnv>,
  ): AttachmentServicePorts => ({
    getData: () => dependencies.getDataService(c),
    verifyManagedFileUrl: (fileUrl, context) =>
      verifyManagedFileUrl(c.env, fileUrl, context),
    scheduleUploadCleanup: (before, after) =>
      scheduleRemovedUploadCleanup(c, dependencies, before, after),
  });

  app.openapi(listAttachmentsRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const query = readValidated(c, "query", ApiAttachmentListQuerySchema);

    assertPermission(actor, policyResourceByScope[query.scope], "read");

    const dataService = dependencies.getDataService(c);
    // 활동 삭제는 첨부를 함께 지우지 않는다. 공개 목록과 같이 살아 있는 활동의 첨부만 준다.
    if (
      query.scope === "activity" &&
      query.resourceId &&
      !(await dataService.getActivityById(query.resourceId))
    ) {
      return ok(c, []);
    }

    const data = await dataService.listAttachments(
      query.scope,
      query.resourceId ?? null,
    );

    return ok(c, data);
  });

  app.openapi(createAttachmentRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const body = readValidated(c, "json", ApiCreateAttachmentSchema);

    const data = await createAttachment(buildServicePorts(c), actor, body);

    return ok(c, data, 201);
  });

  app.openapi(updateAttachmentRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const params = readValidated(c, "param", ApiIdParamSchema);

    const body = readValidated(c, "json", ApiUpdateAttachmentSchema);

    const data = await updateAttachment(
      buildServicePorts(c),
      actor,
      params.id,
      body,
    );

    return ok(c, data);
  });

  app.openapi(deleteAttachmentRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);

    const params = readValidated(c, "param", ApiIdParamSchema);

    await deleteAttachment(buildServicePorts(c), actor, params.id);

    return noContent(c);
  });

  app.openapi(listPublicAttachmentsRoute, async (c) => {
    // 활동 UUID를 지어내 부르는 요청마다 캐시 항목이 생기지 않게, 없는 활동의 결과는 저장하지 않는다.
    let resourceExists = true;
    // resourceId는 활동 첨부에만 뜻이 있다. 후원 자료에 붙은 값은 조회와 캐시 키에서 모두 뺀다.
    const query = readValidated(c, "query", ApiAttachmentListQuerySchema);
    const isActivityScope = query.scope === "activity";
    return respondWithPublicCache(
      c,
      async () => {
        const data = await listPublicAttachments(
          buildServicePorts(c),
          isActivityScope ? query : { scope: query.scope },
        );
        resourceExists = data !== null;
        return ok(c, data ?? []);
      },
      {
        keyQueryParams: isActivityScope ? ["scope", "resourceId"] : ["scope"],
        shouldStore: () => resourceExists,
      },
    );
  });
};
