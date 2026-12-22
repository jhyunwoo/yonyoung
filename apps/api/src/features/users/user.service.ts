import type { z } from "zod";
import {
  can,
  canAssignRole,
  isMemberLikeRole,
  normalizeRole,
} from "../../shared/authorization/policy";
import type { Actor } from "../../shared/authorization/types";
import { AppError } from "../../shared/errors/AppError";
import { readBeforeUploadCleanup } from "../../shared/storage/upload-cleanup";
import type { AuditRepository } from "../audit/audit.model";
import {
  readChangedFields,
  recordAuditLog,
  withUpdatedByActor,
} from "../audit/audit.service";
import type { ScheduleUploadCleanup } from "../uploads/upload.model";
import type {
  ApiAdminUpdateUserSchema,
  ApiBulkUpdateUserRoleSchema,
  ApiMemberProfileUpdateSchema,
} from "./user.contract";
import type { UserRepository } from "./user.model";
import {
  assertPresidentRemains,
  canManageTargetUser,
  canReadAllUsers,
  readActorGenerationIdSet,
  readTargetGenerationIds,
  addsForeignUploadKey,
  readOwnUploadKeys,
  readUserUploadValues,
  sanitizeUserUrlFields,
} from "./user.policy";

/**
 * `getData`는 요청 하나에서 D1 세션을 얻는 시점을 그대로 지키려고 함수로 받는다.
 * 접근 검사를 통과한 뒤 원래 `getDataService(c)`를 부르던 자리에서만 부른다.
 */
export type UserServicePorts = {
  getData: () => Pick<
    UserRepository,
    | "listUsers"
    | "listUsersByIds"
    | "listUsersByGenerationIds"
    | "countUsersByRole"
    | "getUserById"
    | "updateUser"
    | "bulkUpdateUsersRole"
    | "deleteUser"
  > &
    Pick<AuditRepository, "createAuditLog">;
  scheduleUploadCleanup: ScheduleUploadCleanup;
  /** 본인 수정용. 정리는 테이블 전체를 읽으므로 회원별로 횟수를 제한한다. */
  scheduleOwnUploadCleanup: ScheduleUploadCleanup;
};

export const listVisibleUsers = async (
  ports: UserServicePorts,
  actor: Actor,
) => {
  if (canReadAllUsers(actor.role)) {
    const data = await ports.getData().listUsers();
    return data.map(sanitizeUserUrlFields);
  }

  if (actor.role === "manager") {
    const actorGenerationIdSet = readActorGenerationIdSet(actor);

    if (actorGenerationIdSet.size === 0) {
      return [];
    }

    const data = await ports
      .getData()
      .listUsersByGenerationIds(Array.from(actorGenerationIdSet));
    return data.map(sanitizeUserUrlFields);
  }

  if (isMemberLikeRole(actor.role)) {
    const me = await ports.getData().getUserById(actor.id);
    if (!me) {
      throw AppError.notFound();
    }
    return [sanitizeUserUrlFields(me)];
  }

  throw AppError.forbidden();
};

export const getVisibleUser = async (
  ports: UserServicePorts,
  actor: Actor,
  id: string,
) => {
  const isSelf = actor.id === id;
  if (!canReadAllUsers(actor.role) && actor.role !== "manager" && !isSelf) {
    throw AppError.forbidden();
  }

  const data = await ports.getData().getUserById(id);
  if (!data) {
    throw AppError.notFound();
  }

  if (actor.role === "manager" && !isSelf) {
    const actorGenerationIdSet = readActorGenerationIdSet(actor);
    if (
      actorGenerationIdSet.size === 0 ||
      !readTargetGenerationIds(data).some((generationId) =>
        actorGenerationIdSet.has(generationId),
      )
    ) {
      throw AppError.forbidden();
    }
  }

  return sanitizeUserUrlFields(data);
};

export const bulkUpdateRole = async (
  ports: UserServicePorts,
  actor: Actor,
  input: z.output<typeof ApiBulkUpdateUserRoleSchema>,
) => {
  if (!can(actor.role, "user", "update")) {
    throw AppError.forbidden();
  }

  if (!canAssignRole(actor.role, input.role)) {
    throw AppError.forbidden(
      "본인보다 높은 등급으로 권한을 변경할 수 없습니다.",
    );
  }

  const dataService = ports.getData();
  const targetUserIds = Array.from(new Set(input.userIds));
  const users = await dataService.listUsersByIds(targetUserIds);
  const userById = new Map(users.map((candidate) => [candidate.id, candidate]));
  const targetUsers = input.userIds.map(
    (userId) => userById.get(userId) ?? null,
  );
  if (targetUsers.some((user) => user === null)) {
    throw AppError.badRequest("일부 대상 사용자를 찾을 수 없습니다.");
  }

  const unauthorizedTargetExists = targetUsers.some(
    (candidate) =>
      candidate !== null &&
      !canManageTargetUser(actor, {
        id: candidate.id,
        role: candidate.role,
      }),
  );
  if (unauthorizedTargetExists) {
    throw AppError.forbidden(
      "본인보다 높거나 같은 등급의 사용자는 변경할 수 없습니다.",
    );
  }

  const normalizedNextRole = normalizeRole(input.role);
  const presidentCount = await dataService.countUsersByRole("president");
  const demotedPresidentCount = targetUsers.filter(
    (candidate) =>
      candidate !== null &&
      normalizeRole(candidate.role) === "president" &&
      normalizedNextRole !== "president",
  ).length;
  assertPresidentRemains({
    presidentCount,
    demotedOrRemovedPresidentCount: demotedPresidentCount,
  });

  const updatedUsers = await dataService.bulkUpdateUsersRole({
    userIds: input.userIds,
    role: normalizedNextRole,
  });
  await Promise.all(
    updatedUsers.map((updatedUser) =>
      recordAuditLog({
        dataService,
        actor: actor,
        resourceType: "user",
        resourceId: updatedUser.id,
        action: "update",
        changedFields: ["role", "updatedAt"],
      }),
    ),
  );
  return updatedUsers.map((updatedUser) =>
    sanitizeUserUrlFields(withUpdatedByActor(updatedUser, actor)),
  );
};

export const updateUserAsAdmin = async (
  ports: UserServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiAdminUpdateUserSchema>,
) => {
  if (Object.keys(input).length === 0) {
    throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
  }

  const dataService = ports.getData();
  const currentUser = await dataService.getUserById(id);
  if (!currentUser) {
    throw AppError.notFound();
  }

  if (
    !canManageTargetUser(actor, {
      id: currentUser.id,
      role: currentUser.role,
    })
  ) {
    throw AppError.forbidden(
      "본인보다 높거나 같은 등급의 사용자는 변경할 수 없습니다.",
    );
  }

  const updateInput = { ...input };
  if (updateInput.role !== undefined) {
    if (!canAssignRole(actor.role, updateInput.role)) {
      throw AppError.forbidden(
        "본인보다 높은 등급으로 권한을 변경할 수 없습니다.",
      );
    }

    const currentNormalizedRole = normalizeRole(currentUser.role);
    const nextNormalizedRole = normalizeRole(updateInput.role);
    if (
      currentNormalizedRole === "president" &&
      nextNormalizedRole !== "president"
    ) {
      const presidentCount = await dataService.countUsersByRole("president");
      assertPresidentRemains({
        presidentCount,
        demotedOrRemovedPresidentCount: 1,
      });
    }

    updateInput.role = nextNormalizedRole;
  }

  const data = await dataService.updateUser(id, updateInput);
  if (!data) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup(
    readUserUploadValues(currentUser),
    readUserUploadValues(data),
  );
  await recordAuditLog({
    dataService,
    actor: actor,
    resourceType: "user",
    resourceId: data.id,
    action: "update",
    changedFields: readChangedFields(updateInput, ["updatedAt"]),
  });
  return sanitizeUserUrlFields(withUpdatedByActor(data, actor));
};

export const updateOwnProfile = async (
  ports: UserServicePorts,
  actor: Actor,
  id: string,
  input: z.output<typeof ApiMemberProfileUpdateSchema>,
) => {
  if (Object.keys(input).length === 0) {
    throw AppError.badRequest("수정할 필드를 하나 이상 전달해야 합니다.");
  }

  const dataService = ports.getData();
  const before =
    input.image !== undefined ||
    input.showcaseImageUrls !== undefined ||
    input.personalLink !== undefined
      ? await readBeforeUploadCleanup(() => dataService.getUserById(id))
      : null;
  if (addsForeignUploadKey(id, before, input)) {
    throw AppError.badRequest(
      "프로필에는 본인이 올린 파일의 주소만 넣을 수 있습니다.",
    );
  }
  const data = await dataService.updateUser(id, input);
  if (!data) {
    throw AppError.notFound();
  }
  await ports.scheduleOwnUploadCleanup(
    readOwnUploadKeys(before),
    readOwnUploadKeys(data),
  );
  await recordAuditLog({
    dataService,
    actor: actor,
    resourceType: "user",
    resourceId: data.id,
    action: "update",
    changedFields: readChangedFields(input, ["updatedAt"]),
  });
  return sanitizeUserUrlFields(withUpdatedByActor(data, actor));
};

export const deleteUser = async (
  ports: UserServicePorts,
  actor: Actor,
  id: string,
): Promise<void> => {
  const isSelf = actor.id === id;
  if (!can(actor.role, "user", "delete")) {
    if (!(isMemberLikeRole(actor.role) && isSelf)) {
      throw AppError.forbidden();
    }
  }

  const dataService = ports.getData();
  const targetUser = await dataService.getUserById(id);
  if (!targetUser) {
    throw AppError.notFound();
  }

  if (
    can(actor.role, "user", "delete") &&
    !canManageTargetUser(actor, {
      id: targetUser.id,
      role: targetUser.role,
    })
  ) {
    throw AppError.forbidden(
      "본인보다 높거나 같은 등급의 사용자는 삭제할 수 없습니다.",
    );
  }

  if (normalizeRole(targetUser.role) === "president") {
    const presidentCount = await dataService.countUsersByRole("president");
    assertPresidentRemains({
      presidentCount,
      demotedOrRemovedPresidentCount: 1,
    });
  }

  const deleted = await dataService.deleteUser(id);
  if (!deleted) {
    throw AppError.notFound();
  }
  await ports.scheduleUploadCleanup(readUserUploadValues(targetUser));
  await recordAuditLog({
    dataService,
    actor: actor,
    resourceType: "user",
    resourceId: id,
    action: "delete",
    changedFields: ["deletedAt"],
  });
};
