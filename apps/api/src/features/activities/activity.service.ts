import type { z } from "zod";
import type { Actor } from "../../shared/authorization/types";
import { requireMeaningfulRichText } from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";
import {
  assertNoForeignUploadKeys,
  readBeforeUploadCleanup,
} from "../../shared/storage/upload-cleanup";
import { assertDateRangePatch } from "../../shared/validation/date-range";
import type { AttachmentRepository } from "../attachments/attachment.model";
import type { AuditRepository } from "../audit/audit.model";
import { readChangedFields, recordAuditLog } from "../audit/audit.service";
import type { ScheduleUploadCleanup } from "../uploads/upload.model";
import type {
  ApiCreateActivityImageBatchSchema,
  ApiCreateActivityImageSchema,
  ApiCreateActivitySchema,
  ApiUpdateActivityImageBatchSchema,
  ApiUpdateActivityImageSchema,
  ApiUpdateActivitySchema,
} from "./activity.contract";
import type { ActivityEntity, ActivityRepository } from "./activity.model";

/**
 * `getData`는 요청 하나에서 D1 세션을 얻는 시점을 그대로 지키려고 함수로 받는다.
 * 원래 `getDataService(c)`를 부르던 자리에서만 부른다.
 */
export type ActivityServicePorts = {
  getData: () => Pick<
    ActivityRepository,
    | "createActivity"
    | "getActivityById"
    | "updateActivity"
    | "deleteActivity"
    | "addActivityImage"
    | "addActivityImages"
    | "updateActivityImage"
    | "updateActivityImages"
    | "deleteActivityImage"
  > &
    Pick<AttachmentRepository, "listAttachments"> &
    Pick<AuditRepository, "createAuditLog">;
  scheduleUploadCleanup: ScheduleUploadCleanup;
};

const DESCRIPTION_REQUIRED_MESSAGE = "활동 설명은 비워둘 수 없습니다.";

/** 활동이 담고 있는 업로드 주소(커버·본문·세부 이미지). 지워진 파일을 찾는 데 쓴다. */
const readActivityUploadValues = (
  activity: Pick<
    ActivityEntity,
    "coverImageUrl" | "description" | "detailImages"
  > | null,
): unknown[] =>
  activity
    ? [
        activity.coverImageUrl,
        activity.description,
        activity.detailImages.map((image) => image.imageUrl),
      ]
    : [];

/**
 * 이 활동에 남이 올린 파일의 주소를 새로 넣지 못하게 한다. 커버와 세부 사진은 서로 주소를
 * 옮길 수 있지만, 본문은 이전 본문과만 비교한다. 남의 사진 주소를 본문에 베껴 두면
 * 올린 사람이 그 사진을 지워도 파일이 계속 공개된다.
 */
const assertOwnActivityUploads = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  next: { images: readonly unknown[]; description?: string },
) => {
  const readCurrent = () => ports.getData().getActivityById(id);
  await assertNoForeignUploadKeys(actor.id, next.images, async () => {
    const current = await readCurrent();
    return current
      ? [
          current.coverImageUrl,
          current.detailImages.map((image) => image.imageUrl),
        ]
      : [];
  });
  await assertNoForeignUploadKeys(actor.id, [next.description], async () => [
    (await readCurrent())?.description,
  ]);
};

// 세부 이미지 변경은 어떤 연산이든 상위 활동의 detailImages 수정으로 기록한다.
const recordDetailImageAudit = (
  dataService: Pick<AuditRepository, "createAuditLog">,
  actor: Actor,
  activityId: string,
) =>
  recordAuditLog({
    dataService,
    actor,
    resourceType: "activity",
    resourceId: activityId,
    action: "update",
    changedFields: ["detailImages"],
  });

export const createActivity = async (
  ports: ActivityServicePorts,
  actor: Actor,
  input: z.output<typeof ApiCreateActivitySchema>,
) => {
  const description = requireMeaningfulRichText(
    input.description,
    DESCRIPTION_REQUIRED_MESSAGE,
  );
  await assertNoForeignUploadKeys(actor.id, [input.coverImageUrl, description]);

  const dataService = ports.getData();
  const data = await dataService.createActivity({ ...input, description });

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "activity",
    resourceId: data.id,
    action: "create",
    changedFields: readChangedFields(input, [
      "title",
      "description",
      "startDate",
      "endDate",
      "coverImageUrl",
      "generationId",
    ]),
  });

  return data;
};

export const updateActivity = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiUpdateActivitySchema>,
) => {
  const patch = { ...input };
  if (patch.description !== undefined) {
    patch.description = requireMeaningfulRichText(
      patch.description,
      DESCRIPTION_REQUIRED_MESSAGE,
    );
  }

  if (Object.keys(patch).length === 0) {
    throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
  }

  await assertDateRangePatch(
    patch,
    () => ports.getData().getActivityById(id),
    "활동 종료 시각은 시작 시각보다 빠를 수 없습니다.",
  );

  await assertOwnActivityUploads(ports, actor, id, {
    images: [patch.coverImageUrl],
    description: patch.description,
  });

  const dataService = ports.getData();
  const before =
    patch.coverImageUrl !== undefined || patch.description !== undefined
      ? await readBeforeUploadCleanup(() => dataService.getActivityById(id))
      : null;
  const data = await dataService.updateActivity(id, patch);
  if (!data) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup(
    readActivityUploadValues(before),
    readActivityUploadValues(data),
  );

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "activity",
    resourceId: data.id,
    action: "update",
    changedFields: readChangedFields(patch, ["updatedAt"]),
  });

  return data;
};

export const deleteActivity = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
): Promise<void> => {
  const dataService = ports.getData();
  const before = await readBeforeUploadCleanup(() =>
    dataService.getActivityById(id),
  );
  // 활동을 지우면 그 활동의 첨부파일도 함께 지워진다.
  const attachments =
    (await readBeforeUploadCleanup(() =>
      dataService.listAttachments("activity", id),
    )) ?? [];
  const deleted = await dataService.deleteActivity(id);
  if (!deleted) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup([
    ...readActivityUploadValues(before),
    attachments.map((attachment) => attachment.fileUrl),
  ]);

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "activity",
    resourceId: id,
    action: "delete",
    changedFields: ["deletedAt"],
  });
};

export const addActivityImage = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiCreateActivityImageSchema>,
) => {
  await assertOwnActivityUploads(ports, actor, id, {
    images: [input.imageUrl],
  });

  const dataService = ports.getData();
  const data = await dataService.addActivityImage(id, input);
  if (!data) {
    throw AppError.notFound("활동을 찾을 수 없습니다.");
  }

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const addActivityImages = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiCreateActivityImageBatchSchema>,
) => {
  await assertOwnActivityUploads(ports, actor, id, {
    images: input.map((item) => item.imageUrl),
  });

  const dataService = ports.getData();
  const data = await dataService.addActivityImages(id, input);
  if (!data) {
    throw AppError.notFound("활동을 찾을 수 없습니다.");
  }

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const updateActivityImages = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiUpdateActivityImageBatchSchema>,
) => {
  await assertOwnActivityUploads(ports, actor, id, {
    images: input.map((item) => item.imageUrl),
  });

  const dataService = ports.getData();
  const before = input.some((item) => item.imageUrl !== undefined)
    ? await readBeforeUploadCleanup(() => dataService.getActivityById(id))
    : null;
  const data = await dataService.updateActivityImages(id, input);
  if (!data) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readActivityUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const updateActivityImage = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  imageId: string,
  input: z.output<typeof ApiUpdateActivityImageSchema>,
) => {
  if (Object.keys(input).length === 0) {
    throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
  }

  await assertOwnActivityUploads(ports, actor, id, {
    images: [input.imageUrl],
  });

  const dataService = ports.getData();
  const before =
    input.imageUrl !== undefined
      ? await readBeforeUploadCleanup(() => dataService.getActivityById(id))
      : null;
  const data = await dataService.updateActivityImage(id, imageId, input);
  if (!data) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readActivityUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const deleteActivityImage = async (
  ports: ActivityServicePorts,
  actor: Actor,
  id: string,
  imageId: string,
): Promise<void> => {
  const dataService = ports.getData();
  const before = await readBeforeUploadCleanup(() =>
    dataService.getActivityById(id),
  );
  const deleted = await dataService.deleteActivityImage(id, imageId);
  if (!deleted) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readActivityUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);
};
