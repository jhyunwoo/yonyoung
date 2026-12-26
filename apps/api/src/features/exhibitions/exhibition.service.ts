import type { z } from "zod";
import type { Actor } from "../../shared/authorization/types";
import { requireMeaningfulRichText } from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";
import {
  assertNoForeignUploadKeys,
  readBeforeUploadCleanup,
} from "../../shared/storage/upload-cleanup";
import { assertDateRangePatch } from "../../shared/validation/date-range";
import type { AuditRepository } from "../audit/audit.model";
import { readChangedFields, recordAuditLog } from "../audit/audit.service";
import type { ScheduleUploadCleanup } from "../uploads/upload.model";
import type {
  ApiCreateExhibitionImageBatchSchema,
  ApiCreateExhibitionImageSchema,
  ApiCreateExhibitionSchema,
  ApiUpdateExhibitionImageBatchSchema,
  ApiUpdateExhibitionImageSchema,
  ApiUpdateExhibitionSchema,
} from "./exhibition.contract";
import type {
  ExhibitionEntity,
  ExhibitionRepository,
} from "./exhibition.model";

/**
 * `getData`는 요청 하나에서 D1 세션을 얻는 시점을 그대로 지키려고 함수로 받는다.
 * 원래 `getDataService(c)`를 부르던 자리에서만 부른다.
 */
export type ExhibitionServicePorts = {
  getData: () => Pick<
    ExhibitionRepository,
    | "createExhibition"
    | "getExhibitionById"
    | "updateExhibition"
    | "deleteExhibition"
    | "addExhibitionImage"
    | "addExhibitionImages"
    | "updateExhibitionImage"
    | "updateExhibitionImages"
    | "deleteExhibitionImage"
  > &
    Pick<AuditRepository, "createAuditLog">;
  scheduleUploadCleanup: ScheduleUploadCleanup;
};

const DESCRIPTION_REQUIRED_MESSAGE = "전시 설명은 비워둘 수 없습니다.";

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

/**
 * 이 전시에 남이 올린 파일의 주소를 새로 넣지 못하게 한다. 커버와 세부 사진은 서로 주소를
 * 옮길 수 있지만, 본문은 이전 본문과만 비교한다. 남의 사진 주소를 본문에 베껴 두면
 * 올린 사람이 그 사진을 지워도 파일이 계속 공개된다.
 */
const assertOwnExhibitionUploads = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  next: { images: readonly unknown[]; description?: string },
) => {
  const readCurrent = () => ports.getData().getExhibitionById(id);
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

// 세부 이미지 변경은 어떤 연산이든 상위 전시의 detailImages 수정으로 기록한다.
const recordDetailImageAudit = (
  dataService: Pick<AuditRepository, "createAuditLog">,
  actor: Actor,
  exhibitionId: string,
) =>
  recordAuditLog({
    dataService,
    actor,
    resourceType: "exhibition",
    resourceId: exhibitionId,
    action: "update",
    changedFields: ["detailImages"],
  });

export const createExhibition = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  input: z.output<typeof ApiCreateExhibitionSchema>,
) => {
  const sanitizedDescription = requireMeaningfulRichText(
    input.description,
    DESCRIPTION_REQUIRED_MESSAGE,
  );
  await assertNoForeignUploadKeys(actor.id, [
    input.coverImageUrl,
    sanitizedDescription,
  ]);

  const data = await ports.getData().createExhibition({
    ...input,
    description: sanitizedDescription,
  });

  const dataService = ports.getData();
  await recordAuditLog({
    dataService,
    actor,
    resourceType: "exhibition",
    resourceId: data.id,
    action: "create",
    changedFields: readChangedFields(input, [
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

  return data;
};

export const updateExhibition = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiUpdateExhibitionSchema>,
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
    () => ports.getData().getExhibitionById(id),
    "전시 종료 시각은 시작 시각보다 빠를 수 없습니다.",
  );

  await assertOwnExhibitionUploads(ports, actor, id, {
    images: [patch.coverImageUrl],
    description: patch.description,
  });

  const dataService = ports.getData();
  const before =
    patch.coverImageUrl !== undefined || patch.description !== undefined
      ? await readBeforeUploadCleanup(() => dataService.getExhibitionById(id))
      : null;
  const data = await dataService.updateExhibition(id, patch);
  if (!data) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup(
    readExhibitionUploadValues(before),
    readExhibitionUploadValues(data),
  );

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "exhibition",
    resourceId: data.id,
    action: "update",
    changedFields: readChangedFields(patch, ["updatedAt"]),
  });

  return data;
};

export const deleteExhibition = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
): Promise<void> => {
  const dataService = ports.getData();
  const before = await readBeforeUploadCleanup(() =>
    dataService.getExhibitionById(id),
  );
  const deleted = await dataService.deleteExhibition(id);
  if (!deleted) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup(readExhibitionUploadValues(before));

  await recordAuditLog({
    dataService,
    actor,
    resourceType: "exhibition",
    resourceId: id,
    action: "delete",
    changedFields: ["deletedAt"],
  });
};

export const addExhibitionImage = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiCreateExhibitionImageSchema>,
) => {
  await assertOwnExhibitionUploads(ports, actor, id, {
    images: [input.imageUrl],
  });

  const dataService = ports.getData();
  const data = await dataService.addExhibitionImage(id, input);
  if (!data) {
    throw AppError.notFound("전시를 찾을 수 없습니다.");
  }

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const addExhibitionImages = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiCreateExhibitionImageBatchSchema>,
) => {
  await assertOwnExhibitionUploads(ports, actor, id, {
    images: input.map((item) => item.imageUrl),
  });

  const dataService = ports.getData();
  const data = await dataService.addExhibitionImages(id, input);
  if (!data) {
    throw AppError.notFound("전시를 찾을 수 없습니다.");
  }

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const updateExhibitionImages = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiUpdateExhibitionImageBatchSchema>,
) => {
  await assertOwnExhibitionUploads(ports, actor, id, {
    images: input.map((item) => item.imageUrl),
  });

  const dataService = ports.getData();
  const before = input.some((item) => item.imageUrl !== undefined)
    ? await readBeforeUploadCleanup(() => dataService.getExhibitionById(id))
    : null;
  const data = await dataService.updateExhibitionImages(id, input);
  if (!data) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readExhibitionUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const updateExhibitionImage = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  imageId: string,
  input: z.output<typeof ApiUpdateExhibitionImageSchema>,
) => {
  if (Object.keys(input).length === 0) {
    throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
  }

  await assertOwnExhibitionUploads(ports, actor, id, {
    images: [input.imageUrl],
  });

  const dataService = ports.getData();
  const before =
    input.imageUrl !== undefined
      ? await readBeforeUploadCleanup(() => dataService.getExhibitionById(id))
      : null;
  const data = await dataService.updateExhibitionImage(id, imageId, input);
  if (!data) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readExhibitionUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);

  return data;
};

export const deleteExhibitionImage = async (
  ports: ExhibitionServicePorts,
  actor: Actor,
  id: string,
  imageId: string,
): Promise<void> => {
  const dataService = ports.getData();
  const before = await readBeforeUploadCleanup(() =>
    dataService.getExhibitionById(id),
  );
  const deleted = await dataService.deleteExhibitionImage(id, imageId);
  if (!deleted) {
    throw AppError.notFound("세부 이미지를 찾을 수 없습니다.");
  }
  await ports.scheduleUploadCleanup(readExhibitionUploadValues(before));

  await recordDetailImageAudit(dataService, actor, id);
};
