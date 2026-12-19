import { can } from "../../shared/authorization/policy";
import type { Resource, Role } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import { parseManagedObjectKey } from "../../shared/storage/object-keys";
import type { AttachmentScope } from "./attachment.model";

// 첨부파일 권한은 scope별로 다른 리소스 정책을 따른다:
// site_donate(후원 페이지)는 site_setting(회장/부회장 전용), activity는 활동 관리 권한(운영진 이상)
export const policyResourceByScope: Record<AttachmentScope, Resource> = {
  activity: "activity",
  site_donate: "site_setting",
};

const uploadPathByScope: Record<AttachmentScope, "activities" | "site"> = {
  activity: "activities",
  site_donate: "site",
};

export const canManageScope = (role: Role, scope: AttachmentScope): boolean => {
  const resource = policyResourceByScope[scope];
  return can(role, resource, "create") || can(role, resource, "update");
};

export const assertActivityScopeHasResourceId = (
  scope: AttachmentScope,
  resourceId: string | null | undefined,
): void => {
  if (scope === "activity" && !resourceId) {
    throw AppError.badRequest(
      "scope=activity에는 resourceId(활동 UUID)가 필요합니다.",
    );
  }
};

const MEDIA_PREFIX = "/api/public/media/";

/**
 * fileUrl이 공개 미디어 경로이며 해당 scope의 file 슬롯 objectKey를 가리키는지 본다.
 * actorId를 전달하면 발급 대상 사용자도 맞아야 한다. 서명과 origin은 환경 값이 필요해
 * 여기서 보지 않는다.
 */
export const parseManagedFileUrl = (
  fileUrl: string,
  scope: AttachmentScope,
  actorId?: string,
): { origin: string; objectKey: string; signature: string | null } | null => {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(fileUrl);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return null;
  }

  if (!parsedUrl.pathname.startsWith(MEDIA_PREFIX)) {
    return null;
  }

  let objectKey: string;
  try {
    objectKey = parsedUrl.pathname
      .slice(MEDIA_PREFIX.length)
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
  } catch {
    return null;
  }

  const parsedKey = parseManagedObjectKey(objectKey);
  if (!parsedKey) {
    return null;
  }

  if (
    parsedKey.slot !== "file" ||
    parsedKey.resourcePath !== uploadPathByScope[scope] ||
    (actorId !== undefined && parsedKey.actorId !== actorId)
  ) {
    return null;
  }

  return {
    origin: parsedUrl.origin,
    objectKey,
    signature: parsedUrl.searchParams.get("sig"),
  };
};
