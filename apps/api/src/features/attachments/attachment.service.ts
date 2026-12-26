import type { z } from "zod";
import type { Actor } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import { assertNoForeignUploadKeys } from "../../shared/storage/upload-cleanup";
import { isHttpUrl } from "../../shared/validation/url";
import type { ActivityRepository } from "../activities/activity.model";
import type { AuditRepository } from "../audit/audit.model";
import { recordAuditLog } from "../audit/audit.service";
import type { ScheduleUploadCleanup } from "../uploads/upload.model";
import type {
  ApiAttachmentListQuerySchema,
  ApiCreateAttachmentSchema,
  ApiUpdateAttachmentSchema,
} from "./attachment.contract";
import type {
  AttachmentRepository,
  AttachmentScope,
  CreateAttachmentInput,
} from "./attachment.model";
import {
  assertActivityScopeHasResourceId,
  canManageScope,
} from "./attachment.policy";

/**
 * `getData`는 요청 하나에서 D1 세션을 얻는 시점을 그대로 지키려고 함수로 받는다.
 * 원래 `getDataService(c)`를 부르던 자리에서만 부른다.
 */
export type AttachmentServicePorts = {
  getData: () => AttachmentRepository &
    AuditRepository &
    Pick<ActivityRepository, "getActivityById">;
  /** 환경 값(origin·서명 비밀키)이 필요한 파일 URL 검증. `actorId`가 있으면 발급 대상도 맞아야 한다. */
  verifyManagedFileUrl: (
    fileUrl: string,
    context: { scope: AttachmentScope; actorId?: string },
  ) => Promise<boolean>;
  scheduleUploadCleanup: ScheduleUploadCleanup;
};

export const createAttachment = async (
  ports: AttachmentServicePorts,
  actor: Actor,
  body: z.output<typeof ApiCreateAttachmentSchema>,
) => {
  if (!canManageScope(actor.role, body.scope)) {
    throw AppError.forbidden();
  }

  assertActivityScopeHasResourceId(body.scope, body.resourceId);

  const isLinkAttachment = body.linkUrl !== undefined;
  if (
    !isLinkAttachment &&
    !(await ports.verifyManagedFileUrl(body.fileUrl ?? "", {
      scope: body.scope,
      actorId: actor.id,
    }))
  ) {
    throw AppError.badRequest(
      "fileUrl이 올바르지 않습니다. 업로드 완료 후 발급된 공개 미디어 URL을 전달해 주세요.",
    );
  }

  // 검증은 파일 주소의 경로만 본다. 링크 주소나 쿼리에 남의 키를 적는 것도 막는다.
  await assertNoForeignUploadKeys(actor.id, [body.fileUrl, body.linkUrl]);

  const createInput: CreateAttachmentInput = {
    scope: body.scope,
    resourceId: body.resourceId ?? null,
    title: body.title,
    fileUrl: body.fileUrl ?? null,
    fileName: body.fileName ?? null,
    fileSize: body.fileSize ?? null,
    mimeType: body.mimeType ?? null,
    linkUrl: body.linkUrl ?? null,
    sortOrder: body.sortOrder,
  };

  const dataService = ports.getData();
  const data = await dataService.addAttachment(createInput);
  if (!data) {
    throw AppError.notFound("첨부할 활동을 찾을 수 없습니다.");
  }

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "attachment",
    resourceId: data.id,
    action: "create",
    changedFields: isLinkAttachment
      ? ["title", "linkUrl"]
      : ["title", "fileUrl", "fileName", "fileSize", "mimeType"],
  });

  return data;
};

export const updateAttachment = async (
  ports: AttachmentServicePorts,
  actor: Actor,
  id: string,
  patch: z.output<typeof ApiUpdateAttachmentSchema>,
) => {
  const dataService = ports.getData();
  const existing = await dataService.getAttachmentById(id);
  if (!existing) {
    throw AppError.notFound("첨부파일을 찾을 수 없습니다.");
  }

  if (!canManageScope(actor.role, existing.scope)) {
    throw AppError.forbidden();
  }

  const data = await dataService.updateAttachment(id, patch);
  if (!data) {
    throw AppError.notFound("첨부파일을 찾을 수 없습니다.");
  }

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "attachment",
    resourceId: data.id,
    action: "update",
    changedFields: Object.keys(patch).sort(),
  });

  return data;
};

export const deleteAttachment = async (
  ports: AttachmentServicePorts,
  actor: Actor,
  id: string,
): Promise<void> => {
  const dataService = ports.getData();
  const existing = await dataService.getAttachmentById(id);
  if (!existing) {
    throw AppError.notFound("첨부파일을 찾을 수 없습니다.");
  }

  if (!canManageScope(actor.role, existing.scope)) {
    throw AppError.forbidden();
  }

  const deleted = await dataService.deleteAttachment(id);
  if (!deleted) {
    throw AppError.notFound("첨부파일을 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup([existing.fileUrl]);

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "attachment",
    resourceId: id,
    action: "delete",
    changedFields: ["deleted"],
  });
};

/**
 * 공개 목록: 살아 있는 활동의 첨부 중 링크이거나 검증된 관리 파일 URL인 것만 준다.
 * 활동이 없으면 `null`이다.
 */
export const listPublicAttachments = async (
  ports: AttachmentServicePorts,
  query: z.output<typeof ApiAttachmentListQuerySchema>,
) => {
  const dataService = ports.getData();
  if (query.scope === "activity") {
    if (!query.resourceId) {
      return null;
    }

    const activity = await dataService.getActivityById(query.resourceId);
    if (!activity) {
      return null;
    }
  }

  const data = await dataService.listAttachments(
    query.scope,
    query.resourceId ?? null,
  );

  const publicVisibility = await Promise.all(
    data.map(async (attachment) => {
      if (attachment.linkUrl !== null) {
        return isHttpUrl(attachment.linkUrl);
      }

      if (attachment.fileUrl === null) {
        return false;
      }

      return ports.verifyManagedFileUrl(attachment.fileUrl, {
        scope: attachment.scope,
      });
    }),
  );

  return data.filter((_, index) => publicVisibility[index]);
};
