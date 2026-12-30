import { type OpenAPIHono, createRoute } from "@hono/zod-openapi";
import type { Context } from "hono";
import { noContent, ok } from "../../shared/http/response";
import {
  ALLOWED_ATTACHMENT_CONTENT_TYPES,
  UPLOAD_LIMITS,
} from "../../shared/storage/object-keys";
import {
  invalidateR2UsageCache,
  type R2UsageScanResult,
} from "../../platform/storage/r2-usage";
import { isNoSuchMultipartUploadError } from "./r2-presign-service";
import {
  createdResponse,
  dataResponse,
  errorResponses,
  jsonBody,
  noContentResponse,
} from "../../shared/openapi/responses";
import { can } from "../../shared/authorization/policy";
import type { Actor } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import { readValidated } from "../../shared/http/validated-input";
import type { HonoAppEnv } from "../../shared/env/bindings";
import {
  ApiMultipartUploadAbortRequestSchema,
  ApiMultipartUploadCompleteRequestSchema,
  ApiMultipartUploadCompleteResponseSchema,
  ApiMultipartUploadInitRequestSchema,
  ApiMultipartUploadInitResponseSchema,
  ApiMultipartUploadPartRequestSchema,
  ApiMultipartUploadPartResponseSchema,
  ApiPresignRequestSchema,
  ApiPresignResponseSchema,
  ApiUploadSettleRequestSchema,
} from "./upload.contract";
import type {
  MultipartUploadStateStore,
  PresignService,
  UploadPorts,
  UploadReservationStore,
} from "./upload.model";
import { settleSingleUpload } from "./upload-capacity.service";
import {
  abortTrackedMultipartUpload,
  completeTrackedMultipartUpload,
  issueMultipartPartUrl,
} from "./multipart-upload.service";
import { initMultipartUpload, issueSingleUpload } from "./upload-issue.service";
import {
  assertCanCreateOrUpdate,
  assertUserProfileUploadAllowed,
  type ManagedResource,
  type UploadResourcePath,
  type UploadSlot,
} from "./upload.policy";

type App = OpenAPIHono<HonoAppEnv>;

export type UploadRouteDependencies = ActorDependencies & {
  getPresignService: (c: Context<HonoAppEnv>) => PresignService;
  getMultipartUploadStateStore: (
    c: Context<HonoAppEnv>,
  ) => MultipartUploadStateStore;
  getUploadReservationStore: (c: Context<HonoAppEnv>) => UploadReservationStore;
  readR2TotalUsageBytes: (c: Context<HonoAppEnv>) => Promise<R2UsageScanResult>;
  findUploadedObjectSize: (
    c: Context<HonoAppEnv>,
    keyPrefix: string,
  ) => Promise<number | null>;
  readUploadedUsage: (
    c: Context<HonoAppEnv>,
    keyPrefix: string,
  ) => Promise<{ bytes: number; objectCount: number; complete: boolean }>;
};

const resolveWaitUntil = (
  c: Context<HonoAppEnv>,
): ((promise: Promise<unknown>) => void) | undefined => {
  try {
    const executionCtx = c.executionCtx;
    return executionCtx?.waitUntil?.bind(executionCtx);
  } catch {
    return undefined;
  }
};

/**
 * 업로드 유스케이스에 넘길 포트를 요청 하나에 묶는다. 저장소는 getter로만 넘겨, 유스케이스가
 * 원래 `dependencies.getX(c)`를 부르던 자리에서 D1 세션을 열게 한다.
 */
const createUploadPorts = (
  c: Context<HonoAppEnv>,
  dependencies: UploadRouteDependencies,
): UploadPorts => ({
  presign: () => dependencies.getPresignService(c),
  reservations: () => dependencies.getUploadReservationStore(c),
  multipartState: () => dependencies.getMultipartUploadStateStore(c),
  readTotalUsageBytes: () => dependencies.readR2TotalUsageBytes(c),
  invalidateUsage: () =>
    invalidateR2UsageCache({
      bucketName: c.env?.R2_BUCKET,
      waitUntil: resolveWaitUntil(c),
    }),
  findUploadedObjectSize: (keyPrefix) =>
    dependencies.findUploadedObjectSize(c, keyPrefix),
  isNoSuchMultipartUploadError,
});

type ResourcePresignRouteOptions = {
  routePath: string;
  operationId: string;
  // 권한 판정에 사용할 정책 리소스
  resource: ManagedResource;
  // R2 objectKey의 최상위 경로
  uploadResourcePath: UploadResourcePath;
  slot: Exclude<UploadSlot, "profile">;
  // 생략 시 이미지 형식만 허용
  allowedContentTypes?: readonly string[];
};

const registerResourcePresignRoute = (
  app: App,
  dependencies: UploadRouteDependencies,
  options: ResourcePresignRouteOptions,
) => {
  const route = createRoute({
    method: "post",
    path: options.routePath,
    tags: ["Uploads"],
    operationId: options.operationId,
    security: [{ cookieAuth: [] }],
    request: {
      body: jsonBody(ApiPresignRequestSchema, "Presigned URL 발급 요청"),
    },
    responses: {
      201: createdResponse(ApiPresignResponseSchema, "Presigned URL 발급 성공"),
      400: errorResponses[400],
      401: errorResponses[401],
      403: errorResponses[403],
      409: errorResponses[409],
      413: errorResponses[413],
      415: errorResponses[415],
      500: errorResponses[500],
    },
  });

  app.openapi(route, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const data = await issueSingleUpload(createUploadPorts(c, dependencies), {
      actor,
      authorize: (role) => assertCanCreateOrUpdate(role, options.resource),
      request: readValidated(c, "json", ApiPresignRequestSchema),
      maxFileSizeBytes: UPLOAD_LIMITS.maxSinglePartBytes,
      allowedContentTypes: options.allowedContentTypes,
      resource: options.uploadResourcePath,
      slot: options.slot,
    });
    return ok(c, data, 201);
  });
};

const registerResourceMultipartInitRoute = (
  app: App,
  dependencies: UploadRouteDependencies,
  options: ResourcePresignRouteOptions,
) => {
  const route = createRoute({
    method: "post",
    path: options.routePath,
    tags: ["Uploads"],
    operationId: options.operationId,
    security: [{ cookieAuth: [] }],
    request: {
      body: jsonBody(
        ApiMultipartUploadInitRequestSchema,
        "멀티파트 업로드 초기화 요청",
      ),
    },
    responses: {
      201: createdResponse(
        ApiMultipartUploadInitResponseSchema,
        "멀티파트 업로드 초기화 성공",
      ),
      400: errorResponses[400],
      401: errorResponses[401],
      403: errorResponses[403],
      409: errorResponses[409],
      413: errorResponses[413],
      415: errorResponses[415],
      500: errorResponses[500],
    },
  });

  app.openapi(route, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const data = await initMultipartUpload(createUploadPorts(c, dependencies), {
      actor,
      authorize: (role) => assertCanCreateOrUpdate(role, options.resource),
      request: readValidated(c, "json", ApiMultipartUploadInitRequestSchema),
      maxFileSizeBytes: UPLOAD_LIMITS.maxMultipartBytes,
      allowedContentTypes: options.allowedContentTypes,
      resource: options.uploadResourcePath,
      slot: options.slot,
    });
    return ok(c, data, 201);
  });
};

const userProfilePresignRoute = createRoute({
  method: "post",
  path: "/api/users/presign/profile",
  tags: ["Uploads"],
  operationId: "issueUserProfilePresign",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiPresignRequestSchema,
      "프로필 업로드 Presigned URL 발급 요청",
    ),
  },
  responses: {
    201: createdResponse(ApiPresignResponseSchema, "Presigned URL 발급 성공"),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    409: errorResponses[409],
    413: errorResponses[413],
    415: errorResponses[415],
    429: errorResponses[429],
    500: errorResponses[500],
  },
});

/**
 * 프로필 업로드는 모든 회원 역할에 열려 있고, 용량 한도는 진행 중인 예약만 센다. 업로드를 끝내고
 * 정산하면 예약이 풀리므로 한도가 없으면 회원 한 명이 반복 업로드로 버킷 전체를 채우거나 객체 수를
 * 늘려 사용량 집계(그리고 모든 업로드)를 막을 수 있다. 회원별 발급 횟수를 제한해 그 속도를 늦춘다.
 * 바인딩이 없는 환경(로컬·테스트)과 한도 조회 실패는 통과시킨다 — 프로필 사진 변경 자체를 막지 않기 위해서다.
 */
const enforceProfileUploadRateLimit = async (
  c: Context<HonoAppEnv>,
  actorId: string,
): Promise<void> => {
  const limiter = c.env?.PROFILE_UPLOAD_RATE_LIMITER;
  if (!limiter) {
    return;
  }

  let allowed: boolean;
  try {
    const result = await limiter.limit({ key: `profile-upload:${actorId}` });
    allowed = result.success;
  } catch {
    allowed = true;
  }
  if (!allowed) {
    throw AppError.tooManyRequests(
      "프로필 업로드 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
    );
  }
};

/**
 * 발급 횟수 제한은 버킷이 차는 속도만 늦춘다. 정산한 파일은 예약에서 빠지므로, 이미 올려 둔
 * 파일의 총량과 개수도 회원별로 묶어 한 명이 공용 버킷을 채우거나 객체 수를 늘려 모두의 업로드를
 * 막지 못하게 한다. 회원 정보를 관리하는 부장 이상은 다른 회원의 사진도 자기 이름 아래에 올리므로 뺀다.
 */
const enforceProfileStorageQuota = async (
  c: Context<HonoAppEnv>,
  dependencies: UploadRouteDependencies,
  actor: Actor,
): Promise<void> => {
  if (can(actor.role, "user", "update")) {
    return;
  }

  const usage = await dependencies.readUploadedUsage(
    c,
    `users/${actor.id}/profile/`,
  );
  if (
    !usage.complete ||
    usage.bytes >= UPLOAD_LIMITS.maxProfileStorageBytesPerActor ||
    usage.objectCount >= UPLOAD_LIMITS.maxProfileObjectsPerActor
  ) {
    throw AppError.payloadTooLarge(
      "프로필에 올릴 수 있는 전체 용량을 넘었습니다. 쓰지 않는 파일은 일주일쯤 지나야 지워지니, 급하면 운영진에게 알려 주세요.",
    );
  }
};

const userProfileMultipartInitRoute = createRoute({
  method: "post",
  path: "/api/users/multipart/profile/init",
  tags: ["Uploads"],
  operationId: "initUserProfileMultipartUpload",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiMultipartUploadInitRequestSchema,
      "프로필 멀티파트 업로드 초기화 요청",
    ),
  },
  responses: {
    201: createdResponse(
      ApiMultipartUploadInitResponseSchema,
      "멀티파트 업로드 초기화 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    409: errorResponses[409],
    413: errorResponses[413],
    415: errorResponses[415],
    429: errorResponses[429],
    500: errorResponses[500],
  },
});

const multipartPartRoute = createRoute({
  method: "post",
  path: "/api/uploads/multipart/part",
  tags: ["Uploads"],
  operationId: "issueMultipartUploadPartPresign",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiMultipartUploadPartRequestSchema,
      "멀티파트 개별 파트 presigned URL 발급 요청",
    ),
  },
  responses: {
    200: dataResponse(
      ApiMultipartUploadPartResponseSchema,
      "파트 업로드 URL 발급 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    422: errorResponses[422],
    500: errorResponses[500],
  },
});

const multipartCompleteRoute = createRoute({
  method: "post",
  path: "/api/uploads/multipart/complete",
  tags: ["Uploads"],
  operationId: "completeMultipartUpload",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiMultipartUploadCompleteRequestSchema,
      "멀티파트 업로드 완료 요청",
    ),
  },
  responses: {
    200: dataResponse(
      ApiMultipartUploadCompleteResponseSchema,
      "멀티파트 업로드 완료 성공",
    ),
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    422: errorResponses[422],
    500: errorResponses[500],
  },
});

const multipartAbortRoute = createRoute({
  method: "post",
  path: "/api/uploads/multipart/abort",
  tags: ["Uploads"],
  operationId: "abortMultipartUpload",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(
      ApiMultipartUploadAbortRequestSchema,
      "멀티파트 업로드 중단 요청",
    ),
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    500: errorResponses[500],
  },
});

const uploadSettleRoute = createRoute({
  method: "post",
  path: "/api/uploads/settle",
  tags: ["Uploads"],
  operationId: "settleUploadReservation",
  security: [{ cookieAuth: [] }],
  request: {
    body: jsonBody(ApiUploadSettleRequestSchema, "단일 업로드 용량 예약 정산"),
  },
  responses: {
    204: noContentResponse,
    400: errorResponses[400],
    401: errorResponses[401],
    403: errorResponses[403],
    500: errorResponses[500],
  },
});

export const registerUploadRoutes = (
  app: App,
  dependencies: UploadRouteDependencies,
) => {
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/activities/presign/cover",
    operationId: "issueActivityCoverPresign",
    resource: "activity",
    uploadResourcePath: "activities",
    slot: "cover",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/activities/presign/detail",
    operationId: "issueActivityDetailPresign",
    resource: "activity",
    uploadResourcePath: "activities",
    slot: "detail",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/exhibitions/presign/cover",
    operationId: "issueExhibitionCoverPresign",
    resource: "exhibition",
    uploadResourcePath: "exhibitions",
    slot: "cover",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/exhibitions/presign/detail",
    operationId: "issueExhibitionDetailPresign",
    resource: "exhibition",
    uploadResourcePath: "exhibitions",
    slot: "detail",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/recruiting/presign/image",
    operationId: "issueRecruitingImagePresign",
    // 모집 계획 관리(회장/부회장)와 동일한 권한을 요구한다
    resource: "site_setting",
    uploadResourcePath: "notices",
    slot: "image",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/graduation-snap/presign/image",
    operationId: "issueGraduationSnapImagePresign",
    // 졸업스냅 페이지 관리(회장/부회장)와 동일한 권한을 요구한다
    resource: "site_setting",
    uploadResourcePath: "graduation-snap",
    slot: "image",
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/activities/presign/file",
    operationId: "issueActivityFilePresign",
    resource: "activity",
    uploadResourcePath: "activities",
    slot: "file",
    allowedContentTypes: ALLOWED_ATTACHMENT_CONTENT_TYPES,
  });
  registerResourcePresignRoute(app, dependencies, {
    routePath: "/api/site/presign/file",
    operationId: "issueSiteFilePresign",
    resource: "site_setting",
    uploadResourcePath: "site",
    slot: "file",
    allowedContentTypes: ALLOWED_ATTACHMENT_CONTENT_TYPES,
  });

  registerResourceMultipartInitRoute(app, dependencies, {
    routePath: "/api/activities/multipart/cover/init",
    operationId: "initActivityCoverMultipartUpload",
    resource: "activity",
    uploadResourcePath: "activities",
    slot: "cover",
  });
  registerResourceMultipartInitRoute(app, dependencies, {
    routePath: "/api/activities/multipart/detail/init",
    operationId: "initActivityDetailMultipartUpload",
    resource: "activity",
    uploadResourcePath: "activities",
    slot: "detail",
  });
  registerResourceMultipartInitRoute(app, dependencies, {
    routePath: "/api/exhibitions/multipart/cover/init",
    operationId: "initExhibitionCoverMultipartUpload",
    resource: "exhibition",
    uploadResourcePath: "exhibitions",
    slot: "cover",
  });
  registerResourceMultipartInitRoute(app, dependencies, {
    routePath: "/api/exhibitions/multipart/detail/init",
    operationId: "initExhibitionDetailMultipartUpload",
    resource: "exhibition",
    uploadResourcePath: "exhibitions",
    slot: "detail",
  });

  app.openapi(userProfilePresignRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const data = await issueSingleUpload(createUploadPorts(c, dependencies), {
      actor,
      authorize: assertUserProfileUploadAllowed,
      enforceRateLimit: async () => {
        await enforceProfileUploadRateLimit(c, actor.id);
        await enforceProfileStorageQuota(c, dependencies, actor);
      },
      request: readValidated(c, "json", ApiPresignRequestSchema),
      maxFileSizeBytes: UPLOAD_LIMITS.maxProfileImageBytes,
      resource: "users",
      slot: "profile",
    });
    return ok(c, data, 201);
  });

  app.openapi(userProfileMultipartInitRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const data = await initMultipartUpload(createUploadPorts(c, dependencies), {
      actor,
      authorize: assertUserProfileUploadAllowed,
      enforceRateLimit: async () => {
        await enforceProfileUploadRateLimit(c, actor.id);
        await enforceProfileStorageQuota(c, dependencies, actor);
      },
      request: readValidated(c, "json", ApiMultipartUploadInitRequestSchema),
      maxFileSizeBytes: UPLOAD_LIMITS.maxProfileImageBytes,
      resource: "users",
      slot: "profile",
    });
    return ok(c, data, 201);
  });

  app.openapi(multipartPartRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const body = readValidated(c, "json", ApiMultipartUploadPartRequestSchema);
    const data = await issueMultipartPartUrl(
      createUploadPorts(c, dependencies),
      { actor, ...body },
    );
    return ok(c, data);
  });

  app.openapi(multipartCompleteRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const body = readValidated(
      c,
      "json",
      ApiMultipartUploadCompleteRequestSchema,
    );
    const data = await completeTrackedMultipartUpload(
      createUploadPorts(c, dependencies),
      { actor, ...body },
    );
    return ok(c, data);
  });

  app.openapi(multipartAbortRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const body = readValidated(c, "json", ApiMultipartUploadAbortRequestSchema);
    await abortTrackedMultipartUpload(createUploadPorts(c, dependencies), {
      actor,
      ...body,
    });
    return noContent(c);
  });

  // 단일 PUT 업로드의 완료 알림. 규칙은 settleSingleUpload에 있다.
  app.openapi(uploadSettleRoute, async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const body = readValidated(c, "json", ApiUploadSettleRequestSchema);
    await settleSingleUpload(createUploadPorts(c, dependencies), {
      actorId: actor.id,
      ...body,
    });
    return noContent(c);
  });
};
