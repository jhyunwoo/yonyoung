import { normalizeUploadContentType } from "@yonyoung/contracts/uploads";
import {
  can,
  isManagerLikeRole,
  isMemberLikeRole,
} from "../../shared/authorization/policy";
import type { Actor, Resource, Role } from "../../shared/authorization/types";
import {
  ALLOWED_IMAGE_CONTENT_TYPES,
  UPLOAD_LIMITS,
  parseManagedObjectKey,
  type ManagedUploadResourcePath,
  type ManagedUploadSlot,
} from "../../shared/storage/object-keys";
import { AppError } from "../../shared/errors/AppError";
import type { MultipartUploadState } from "./upload.model";

export type ManagedResource = Extract<
  Resource,
  "activity" | "exhibition" | "site_setting"
>;
export type UploadResourcePath = ManagedUploadResourcePath;
export type UploadSlot = ManagedUploadSlot;

export const canCreateOrUpdate = (role: Role, resource: Resource) => {
  return can(role, resource, "create") || can(role, resource, "update");
};

export const resourceByPath: Record<UploadResourcePath, Resource | "user"> = {
  activities: "activity",
  exhibitions: "exhibition",
  users: "user",
  // notices 경로는 모집(recruiting) 이미지와 레거시 공지 이미지가 사용한다
  notices: "site_setting",
  site: "site_setting",
  // 졸업스냅 페이지는 사이트 설정과 같은 권한(회장단)으로 관리한다
  "graduation-snap": "site_setting",
};

/**
 * 본인 프로필 사진 업로드 허용 여부.
 * 부장(manager)처럼 사용자 관리 권한은 없지만 인증된 역할도 본인 프로필은 수정할 수 있어야 한다.
 * 미인증(unverified) 사용자만 막는다.
 */
export const isUserProfileUploadAllowed = (role: Role): boolean => {
  return (
    can(role, "user", "update") ||
    isMemberLikeRole(role) ||
    isManagerLikeRole(role)
  );
};

/**
 * 브라우저가 보낸 Content-Type을 표준 이름으로 맞춘다.
 * Windows의 `application/x-zip-compressed` 같은 별칭이 allowlist에서 415로 거절되지 않게 하고,
 * presign 서명과 저장되는 객체의 Content-Type도 표준 이름으로 통일한다.
 */
export const normalizeUploadRequest = <T extends { contentType: string }>(
  body: T,
): T => ({
  ...body,
  contentType: normalizeUploadContentType(body.contentType),
});

export const assertUserProfileUploadAllowed = (role: Role): void => {
  if (!isUserProfileUploadAllowed(role)) {
    throw AppError.forbidden();
  }
};

export const assertCanCreateOrUpdate = (
  role: Role,
  resource: Resource,
): void => {
  if (!canCreateOrUpdate(role, resource)) {
    throw AppError.forbidden();
  }
};

/** 형식은 415, 크기는 413으로 구분해 응답한다. */
export const assertUploadPayloadAllowed = (
  input: { contentType: string; fileSize: number },
  options: {
    maxFileSizeBytes: number;
    allowedContentTypes?: readonly string[];
  },
): void => {
  const allowedContentTypes =
    options.allowedContentTypes ?? ALLOWED_IMAGE_CONTENT_TYPES;
  if (!allowedContentTypes.includes(input.contentType)) {
    throw AppError.unsupportedMediaType(
      `지원하지 않는 파일 형식입니다. (${allowedContentTypes.join(", ")})`,
    );
  }

  if (input.fileSize > options.maxFileSizeBytes) {
    throw AppError.payloadTooLarge(
      `업로드 최대 크기(${options.maxFileSizeBytes} bytes)를 초과했습니다.`,
    );
  }
};

/**
 * objectKey는 업로더의 actorId를 담고 있다. 멀티파트 후속 요청(파트 URL/완료/중단)은
 * 이 값으로 소유권과 리소스 권한을 함께 확인한다.
 */
export const assertMultipartOwnership = (input: {
  actor: Pick<Actor, "id" | "role">;
  objectKey: string;
}): void => {
  const parsed = parseManagedObjectKey(input.objectKey);
  if (!parsed) {
    throw AppError.badRequest("objectKey 형식이 올바르지 않습니다.");
  }

  if (parsed.actorId !== input.actor.id) {
    throw AppError.forbidden("본인 소유 업로드만 처리할 수 있습니다.");
  }

  const mappedResource = resourceByPath[parsed.resourcePath];
  if (mappedResource === "user") {
    if (!isUserProfileUploadAllowed(input.actor.role)) {
      throw AppError.forbidden();
    }
    return;
  }

  assertCanCreateOrUpdate(input.actor.role, mappedResource);
};

/** 파일 크기를 고정 파트 크기로 나눈 파트 수가 한도 안인지 확인하고 그 수를 돌려준다. */
export const assertMultipartPartCountWithinLimit = (
  fileSize: number,
): number => {
  const expectedPartCount = Math.ceil(
    fileSize / UPLOAD_LIMITS.multipartPartSizeBytes,
  );
  if (expectedPartCount > UPLOAD_LIMITS.multipartMaxParts) {
    throw AppError.payloadTooLarge(
      `파트 수가 허용 범위(${UPLOAD_LIMITS.multipartMaxParts})를 초과합니다.`,
    );
  }
  return expectedPartCount;
};

/** 파트 번호가 초기화 때 확정한 범위 안인지 확인하고, 그 파트가 가져야 할 바이트 수를 돌려준다. */
export const resolveMultipartPartContentLength = (
  state: Pick<MultipartUploadState, "fileSize" | "partSize" | "maxPartNumber">,
  partNumber: number,
): number => {
  if (partNumber > state.maxPartNumber) {
    throw AppError.unprocessableEntity(
      "partNumber가 초기화된 파트 범위를 벗어났습니다.",
    );
  }

  // 마지막 파트만 나머지 바이트를 갖고, 그 앞은 모두 고정 파트 크기다.
  return partNumber === state.maxPartNumber
    ? state.fileSize - state.partSize * (state.maxPartNumber - 1)
    : state.partSize;
};

export const assertUniqueMultipartPartNumbers = (
  parts: ReadonlyArray<{ partNumber: number }>,
): void => {
  const uniquePartCount = new Set(parts.map((part) => part.partNumber)).size;
  if (uniquePartCount !== parts.length) {
    throw AppError.unprocessableEntity("중복된 partNumber가 존재합니다.");
  }
};

/** 완료 요청은 1부터 maxPartNumber까지의 파트를 빠짐없이 담아야 한다. */
export const assertExactMultipartPartSet = (
  parts: ReadonlyArray<{ partNumber: number }>,
  maxPartNumber: number,
): void => {
  const sortedPartNumbers = parts
    .map((part) => part.partNumber)
    .sort((left, right) => left - right);
  const hasExactPartSet =
    sortedPartNumbers.length === maxPartNumber &&
    sortedPartNumbers.every((partNumber, index) => partNumber === index + 1);
  if (!hasExactPartSet) {
    throw AppError.unprocessableEntity(
      "초기화 시 확정된 모든 파트를 빠짐없이 제출해야 합니다.",
    );
  }
};
