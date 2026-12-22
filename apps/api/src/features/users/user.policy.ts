import {
  canAssignRole,
  normalizeRole,
} from "../../shared/authorization/policy";
import type { Actor, Role } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import {
  extractIssuedObjectKeys,
  extractManagedObjectKeys,
  parseManagedObjectKey,
} from "../../shared/storage/object-keys";
import { isHttpUrl } from "../../shared/validation/url";
import type { UserEntity } from "./user.model";

/** 회원이 올린 파일 주소(프로필·대표 사진). 지워진 파일을 찾는 데 쓴다. */
export const readUserUploadValues = (
  target: Pick<UserEntity, "image" | "showcaseImageUrls"> | null,
): unknown[] => (target ? [target.image, target.showcaseImageUrls] : []);

/**
 * 본인 수정에서 정리할 파일. 승인 전 회원도 이미지 주소에 아무 문자열이나 넣을 수 있으므로,
 * 주소 하나에 객체 키 하나, 그리고 본인이 올린 키만 인정한다.
 */
export const readOwnUploadKeys = (
  target: Pick<UserEntity, "id" | "image" | "showcaseImageUrls"> | null,
): string[] =>
  readUserUploadValues(target)
    .flat()
    .flatMap((value) => extractManagedObjectKeys(value).slice(0, 1))
    .filter((key) => parseManagedObjectKey(key)?.actorId === target?.id);

/**
 * 본인 수정에서 남이 올린 파일의 주소를 새로 넣었는지. 회원 행에 적힌 키는 쓰는 중인 파일로 세므로
 * 남의 키를 적어 두면 관리자가 지운 파일이 계속 공개된다. 회장단이 대신 올려 준 기존 사진은 허용한다.
 */
export const addsForeignUploadKey = (
  actorId: string,
  before: Pick<
    UserEntity,
    "image" | "showcaseImageUrls" | "personalLink"
  > | null,
  input: Partial<
    Pick<UserEntity, "image" | "showcaseImageUrls" | "personalLink">
  >,
): boolean => {
  const readKeys = (value: typeof input | null): string[] =>
    [value?.image, value?.showcaseImageUrls, value?.personalLink]
      .flat()
      .flatMap((url) => extractIssuedObjectKeys(url ?? ""));
  const existing = new Set(readKeys(before));
  return readKeys(input).some(
    (key) => !existing.has(key) && key.split("/")[1] !== actorId,
  );
};

export const canReadAllUsers = (role: string): boolean =>
  role === "president" || role === "vice_president";

type UserUrlFields = {
  image: string | null;
  showcaseImageUrls: string[];
  personalLink: string | null;
  generationId: string | null;
  generationIds?: string[];
};

export const sanitizeUserUrlFields = <T extends UserUrlFields>(
  user: T,
): T & { generationIds: string[] } => {
  const image = user.image?.trim() ?? null;
  const personalLink = user.personalLink?.trim() ?? null;
  return {
    ...user,
    image: image && isHttpUrl(image) ? image : null,
    showcaseImageUrls: user.showcaseImageUrls
      .map((url) => url.trim())
      .filter(isHttpUrl),
    personalLink: personalLink && isHttpUrl(personalLink) ? personalLink : null,
    generationIds:
      user.generationIds ?? (user.generationId ? [user.generationId] : []),
  };
};

export const canManageTargetUser = (
  actor: {
    id: string;
    role: Role;
  },
  targetUser: {
    id: string;
    role: string | null;
  },
): boolean => {
  if (actor.id === targetUser.id) {
    return true;
  }

  return (
    canAssignRole(actor.role, targetUser.role) &&
    normalizeRole(actor.role) !== normalizeRole(targetUser.role)
  );
};

/** 회장이 한 명도 남지 않게 되는 변경(강등·삭제)을 막는다. */
export const assertPresidentRemains = (input: {
  presidentCount: number;
  demotedOrRemovedPresidentCount: number;
}): void => {
  if (input.presidentCount - input.demotedOrRemovedPresidentCount <= 0) {
    throw AppError.badRequest("회장 권한은 최소 1명 이상 유지되어야 합니다.");
  }
};

/** 행위자가 맡은 기수 id 모음(`generationIds`와 `generationId`). */
export const readActorGenerationIdSet = (
  actor: Pick<Actor, "generationId" | "generationIds">,
): Set<string> => {
  const actorGenerationIdSet = new Set(actor.generationIds ?? []);
  if (actor.generationId) {
    actorGenerationIdSet.add(actor.generationId);
  }
  return actorGenerationIdSet;
};

/** 대상 회원의 기수 id. `generationIds`가 비어 있으면 `generationId`로 대신한다. */
export const readTargetGenerationIds = (
  target: Pick<UserEntity, "generationId" | "generationIds">,
): string[] =>
  (target.generationIds?.length ?? 0) > 0
    ? (target.generationIds ?? [])
    : target.generationId
      ? [target.generationId]
      : [];
