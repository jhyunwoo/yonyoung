import type { Actor, Role } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import { MissingStorageConfigError } from "../../shared/errors/storage-config-error";
import { buildUploadObjectKeyPrefix } from "../../shared/storage/object-keys";
import {
  MULTIPART_UPLOAD_STATE_TTL_MS,
  MultipartUploadLimitError,
  type UploadPorts,
} from "./upload.model";
import {
  assertMultipartPartCountWithinLimit,
  assertUploadPayloadAllowed,
  normalizeUploadRequest,
  type UploadResourcePath,
  type UploadSlot,
} from "./upload.policy";
import {
  MULTIPART_UPLOAD_CAPACITY_RESERVATION_TTL_MS,
  SINGLE_UPLOAD_CAPACITY_RESERVATION_TTL_MS,
  SINGLE_UPLOAD_GRANT_TTL_MS,
  releaseUploadReservation,
  reserveStorageCapacityForUpload,
} from "./upload-capacity.service";
import {
  assertMultipartCapacityAvailable,
  initiateTrackedMultipartUpload,
} from "./multipart-upload.service";

const STORAGE_CONFIG_MISSING_MESSAGE =
  "업로드 스토리지 설정이 누락되었습니다. R2_* 환경변수와 공개 URL 서명 시크릿을 확인해 주세요.";

/** presign/멀티파트 초기화 실패를 기존 응답 문구 그대로 매핑한다. */
const toUploadFailureError = (error: unknown, fallbackMessage: string) => {
  if (error instanceof MultipartUploadLimitError) {
    return AppError.conflict(error.message);
  }
  if (error instanceof MissingStorageConfigError) {
    return AppError.internalWithReason(STORAGE_CONFIG_MISSING_MESSAGE);
  }
  return AppError.internalWithReason(fallbackMessage);
};

/** 업로드 발급 요청. 리소스 업로드와 프로필 업로드는 권한 규칙, 크기 한도, 속도 제한만 다르다. */
export type UploadIssueInput = {
  actor: Pick<Actor, "id" | "role">;
  /** 이 업로드를 허용하는 권한 규칙. 허용하지 않으면 던진다. */
  authorize: (role: Role) => void;
  /** 권한 확인 직후, 요청 본문을 검사하기 전에 돈다. 프로필 업로드의 회원별 발급 속도 제한이다. */
  enforceRateLimit?: () => Promise<void>;
  request: { fileName: string; contentType: string; fileSize: number };
  maxFileSizeBytes: number;
  /** 생략 시 이미지 형식만 허용 */
  allowedContentTypes?: readonly string[];
  resource: UploadResourcePath;
  slot: UploadSlot;
};

/** 단일 PUT 업로드 URL을 발급한다. 용량을 먼저 예약하고, 발급에 실패하면 예약을 푼다. */
export const issueSingleUpload = async (
  ports: Pick<UploadPorts, "presign" | "reservations" | "readTotalUsageBytes">,
  input: UploadIssueInput,
) => {
  const { actor } = input;
  input.authorize(actor.role);
  await input.enforceRateLimit?.();

  const body = normalizeUploadRequest(input.request);
  assertUploadPayloadAllowed(body, {
    maxFileSizeBytes: input.maxFileSizeBytes,
    allowedContentTypes: input.allowedContentTypes,
  });

  const fileId = crypto.randomUUID();
  const reservation = await reserveStorageCapacityForUpload(ports, {
    actorId: actor.id,
    fileSize: body.fileSize,
    grantTtlMs: SINGLE_UPLOAD_GRANT_TTL_MS,
    capacityTtlMs: SINGLE_UPLOAD_CAPACITY_RESERVATION_TTL_MS,
    id: buildUploadObjectKeyPrefix({
      actorId: actor.id,
      resource: input.resource,
      slot: input.slot,
      fileId,
    }),
  });

  try {
    const data = await ports.presign().issuePresignedPutUrl({
      actorId: actor.id,
      resource: input.resource,
      slot: input.slot,
      fileName: body.fileName,
      contentType: body.contentType,
      fileSize: body.fileSize,
      fileId,
    });
    return { ...data, reservationId: reservation.id };
  } catch (error) {
    await releaseUploadReservation(reservation);
    throw toUploadFailureError(error, "업로드 URL 발급에 실패했습니다.");
  }
};

/** 멀티파트 업로드를 연다. 만료 세션 정리와 동시 세션 한도 확인 뒤 용량을 예약한다. */
export const initMultipartUpload = async (
  ports: UploadPorts,
  input: UploadIssueInput,
) => {
  const { actor } = input;
  input.authorize(actor.role);
  await input.enforceRateLimit?.();

  const body = normalizeUploadRequest(input.request);
  assertUploadPayloadAllowed(body, {
    maxFileSizeBytes: input.maxFileSizeBytes,
    allowedContentTypes: input.allowedContentTypes,
  });

  const expectedPartCount = assertMultipartPartCountWithinLimit(body.fileSize);

  await assertMultipartCapacityAvailable(ports, { actorId: actor.id });

  const reservation = await reserveStorageCapacityForUpload(ports, {
    actorId: actor.id,
    fileSize: body.fileSize,
    grantTtlMs: MULTIPART_UPLOAD_STATE_TTL_MS,
    capacityTtlMs: MULTIPART_UPLOAD_CAPACITY_RESERVATION_TTL_MS,
  });

  try {
    return await initiateTrackedMultipartUpload(ports, {
      actorId: actor.id,
      upload: {
        resource: input.resource,
        slot: input.slot,
        fileName: body.fileName,
        contentType: body.contentType,
        fileSize: body.fileSize,
      },
      expectedPartCount,
      reservation,
    });
  } catch (error) {
    throw toUploadFailureError(error, "멀티파트 업로드 초기화에 실패했습니다.");
  }
};
