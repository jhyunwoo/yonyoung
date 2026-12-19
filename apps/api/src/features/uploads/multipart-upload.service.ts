import type { Actor } from "../../shared/authorization/types";
import { UPLOAD_LIMITS } from "../../shared/storage/object-keys";
import { AppError, isAppError } from "../../shared/errors/AppError";
import {
  MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT,
  MULTIPART_UPLOAD_STATE_TTL_MS,
  MultipartUploadLimitError,
  type MultipartUploadState,
  type MultipartUploadStateStore,
  type PresignService,
  type UploadPorts,
  type UploadReservationStore,
} from "./upload.model";
import {
  releaseUploadReservation,
  settleUploadReservation,
  type ActiveUploadReservation,
} from "./upload-capacity.service";
import {
  assertExactMultipartPartSet,
  assertMultipartOwnership,
  assertUniqueMultipartPartNumbers,
  resolveMultipartPartContentLength,
  type UploadResourcePath,
  type UploadSlot,
} from "./upload.policy";

const MULTIPART_SESSION_INVALID_MESSAGE =
  "멀티파트 업로드 세션이 유효하지 않거나 만료되었습니다.";

/**
 * 멀티파트 후속 핸들러는 실패를 통째로 500으로 강등해 왔다. 그 동작은 유지하되,
 * 핸들러가 의도적으로 던진 도메인 에러(403/422 등)까지 덮지 않도록 구분한다.
 */
const toMultipartOperationError = (error: unknown, fallbackMessage: string) => {
  if (isAppError(error)) {
    return error;
  }
  return AppError.internalWithReason(fallbackMessage);
};

/**
 * 원격 멀티파트 업로드를 중단하고 로컬 상태를 지운 뒤 용량 예약을 정리한다.
 * 원격 업로드가 이미 없으면(완료·중단·수명 만료) 실제로 올라간 객체가 있을 수 있으므로
 * 예약을 지우지 않고 정산한다.
 *
 * - `keepStateOnAbortFailure`: 원격 중단이 다른 이유로 실패했을 때 던지지 않고 로컬 상태를
 *   남겨 다음 요청이 다시 정리하게 한다. false면 그 에러를 그대로 던진다.
 * - `invalidateUsage`: 주면 정산 뒤 캐시된 버킷 사용량을 버린다.
 */
const abortAndReleaseMultipartUpload = async (input: {
  presign: UploadPorts["presign"];
  reservations: UploadPorts["reservations"];
  isNoSuchMultipartUploadError: UploadPorts["isNoSuchMultipartUploadError"];
  stateStore: MultipartUploadStateStore;
  state: Pick<MultipartUploadState, "uploadId" | "objectKey" | "reservationId">;
  keepStateOnAbortFailure: boolean;
  invalidateUsage?: UploadPorts["invalidateUsage"];
}): Promise<void> => {
  const { uploadId, objectKey, reservationId } = input.state;
  let terminalStateIsAmbiguous = false;
  try {
    await input.presign().abortMultipartUpload({ uploadId, objectKey });
  } catch (error) {
    if (input.isNoSuchMultipartUploadError(error)) {
      terminalStateIsAmbiguous = true;
    } else if (input.keepStateOnAbortFailure) {
      return;
    } else {
      throw error;
    }
  }
  await input.stateStore.remove(uploadId, objectKey);
  if (reservationId) {
    const reservationStore = input.reservations();
    if (terminalStateIsAmbiguous) {
      await settleUploadReservation(
        reservationStore,
        reservationId,
        input.invalidateUsage,
      );
    } else {
      await reservationStore.remove(reservationId).catch(() => undefined);
    }
  }
};

/**
 * 만료된 멀티파트 세션을 원격/로컬 양쪽에서 정리한다.
 * 원격 정리에 실패하면 로컬 상태를 남겨 다음 요청이 재시도하게 한다.
 */
const cleanupExpiredMultipartUploadsForActor = async (input: {
  stateStore: MultipartUploadStateStore;
  reservationStore: UploadReservationStore;
  presignService: PresignService;
  isNoSuchMultipartUploadError: UploadPorts["isNoSuchMultipartUploadError"];
  actorId: string;
  now: number;
}): Promise<void> => {
  const expiredStates = await input.stateStore.listExpiredByActor(
    input.actorId,
    input.now,
    MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT,
  );

  for (const state of expiredStates) {
    try {
      await abortAndReleaseMultipartUpload({
        presign: () => input.presignService,
        reservations: () => input.reservationStore,
        isNoSuchMultipartUploadError: input.isNoSuchMultipartUploadError,
        stateStore: input.stateStore,
        state,
        keepStateOnAbortFailure: true,
      });
    } catch {
      // Keep local state when remote cleanup fails so a later request can retry.
    }
  }
};

/** 새 멀티파트 세션을 열기 전에 만료분을 청소하고 동시 세션 한도를 확인한다. */
export const assertMultipartCapacityAvailable = async (
  ports: Pick<
    UploadPorts,
    | "multipartState"
    | "reservations"
    | "presign"
    | "isNoSuchMultipartUploadError"
  >,
  input: { actorId: string },
): Promise<void> => {
  try {
    const stateStore = ports.multipartState();
    await cleanupExpiredMultipartUploadsForActor({
      stateStore,
      reservationStore: ports.reservations(),
      presignService: ports.presign(),
      isNoSuchMultipartUploadError: ports.isNoSuchMultipartUploadError,
      actorId: input.actorId,
      now: Date.now(),
    });
    await stateStore.assertActorCapacity(input.actorId, Date.now());
  } catch (error) {
    if (error instanceof MultipartUploadLimitError) {
      throw AppError.conflict(error.message);
    }
    throw AppError.internalWithReason(
      "멀티파트 업로드 상태를 확인할 수 없어 업로드를 차단했습니다.",
    );
  }
};

/**
 * 원격 멀티파트 업로드를 열고 로컬 상태와 짝을 맞춘다.
 * 어느 단계에서 실패하든 원격 업로드와 용량 예약이 고아로 남지 않게 되돌린다.
 */
export const initiateTrackedMultipartUpload = async (
  ports: Pick<UploadPorts, "presign" | "multipartState">,
  input: {
    actorId: string;
    upload: {
      resource: UploadResourcePath;
      slot: UploadSlot;
      fileName: string;
      contentType: string;
      fileSize: number;
    };
    expectedPartCount: number;
    reservation: ActiveUploadReservation;
  },
) => {
  const stateStore = ports.multipartState();
  const presignService = ports.presign();
  const now = Date.now();
  try {
    const data = await presignService.initiateMultipartUpload({
      actorId: input.actorId,
      ...input.upload,
    });

    try {
      await stateStore.reserve({
        uploadId: data.uploadId,
        objectKey: data.objectKey,
        reservationId: input.reservation.id,
        actorId: input.actorId,
        contentType: input.upload.contentType,
        fileSize: input.upload.fileSize,
        partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        maxPartNumber: input.expectedPartCount,
        expiresAt: now + MULTIPART_UPLOAD_STATE_TTL_MS,
      });
    } catch (error) {
      try {
        await presignService.abortMultipartUpload({
          uploadId: data.uploadId,
          objectKey: data.objectKey,
        });
      } catch {
        // State reservation failed, so the remote upload is cleaned up best-effort.
      }
      throw error;
    }

    return data;
  } catch (error) {
    await releaseUploadReservation(input.reservation);
    throw error;
  }
};

export type ActiveMultipartSession = {
  state: MultipartUploadState;
  stateStore: MultipartUploadStateStore;
};

/**
 * 멀티파트 후속 요청이 참조하는 세션을 확인한다.
 * 만료된 세션은 여기서 정리한 뒤 "유효하지 않음"으로 응답한다.
 */
export const requireActiveMultipartSession = async (
  ports: UploadPorts,
  input: {
    actor: Pick<Actor, "id">;
    uploadId: string;
    objectKey: string;
  },
): Promise<ActiveMultipartSession> => {
  const stateStore = ports.multipartState();
  const state = await stateStore.get(input.uploadId, input.objectKey);
  if (!state) {
    throw AppError.badRequest(MULTIPART_SESSION_INVALID_MESSAGE);
  }

  if (state.actorId !== input.actor.id) {
    throw AppError.forbidden("본인 소유 업로드만 처리할 수 있습니다.");
  }

  if (state.expiresAt <= Date.now()) {
    // Keep local state when remote abort fails so a later request can retry remote cleanup.
    await abortAndReleaseMultipartUpload({
      presign: ports.presign,
      reservations: ports.reservations,
      isNoSuchMultipartUploadError: ports.isNoSuchMultipartUploadError,
      stateStore,
      state: {
        uploadId: input.uploadId,
        objectKey: input.objectKey,
        reservationId: state.reservationId,
      },
      keepStateOnAbortFailure: true,
      invalidateUsage: ports.invalidateUsage,
    });
    throw AppError.badRequest(MULTIPART_SESSION_INVALID_MESSAGE);
  }

  return { state, stateStore };
};

/** 세션이 확정한 파트 범위 안에서 개별 파트 업로드 URL을 발급한다. */
export const issueMultipartPartUrl = async (
  ports: UploadPorts,
  input: {
    actor: Pick<Actor, "id" | "role">;
    uploadId: string;
    objectKey: string;
    partNumber: number;
  },
) => {
  const { actor, ...body } = input;
  assertMultipartOwnership({ actor, objectKey: body.objectKey });

  try {
    const { state } = await requireActiveMultipartSession(ports, {
      actor,
      uploadId: body.uploadId,
      objectKey: body.objectKey,
    });

    const contentLength = resolveMultipartPartContentLength(
      state,
      body.partNumber,
    );
    return await ports
      .presign()
      .issueMultipartUploadPartUrl({ ...body, contentLength });
  } catch (error) {
    throw toMultipartOperationError(
      error,
      "멀티파트 파트 URL 발급에 실패했습니다.",
    );
  }
};

/** 확정된 파트를 모두 받아 원격 업로드를 완료하고 로컬 상태와 용량 예약을 정산한다. */
export const completeTrackedMultipartUpload = async (
  ports: UploadPorts,
  input: {
    actor: Pick<Actor, "id" | "role">;
    uploadId: string;
    objectKey: string;
    parts: Array<{ partNumber: number; etag: string }>;
  },
) => {
  const { actor, ...body } = input;
  assertMultipartOwnership({ actor, objectKey: body.objectKey });
  assertUniqueMultipartPartNumbers(body.parts);

  try {
    const { state, stateStore } = await requireActiveMultipartSession(ports, {
      actor,
      uploadId: body.uploadId,
      objectKey: body.objectKey,
    });

    assertExactMultipartPartSet(body.parts, state.maxPartNumber);

    let data;
    try {
      data = await ports.presign().completeMultipartUpload(body);
    } catch (error) {
      if (!ports.isNoSuchMultipartUploadError(error)) {
        throw error;
      }

      // The remote upload is already terminal (completed, aborted, or
      // lifecycle-expired). Drop stale local state so retries cannot remain
      // permanently wedged behind an upload that no longer exists.
      await stateStore.remove(body.uploadId, body.objectKey);
      if (state.reservationId) {
        await settleUploadReservation(
          ports.reservations(),
          state.reservationId,
          ports.invalidateUsage,
        );
      }
      throw AppError.badRequest(
        "멀티파트 업로드가 이미 종료되었거나 만료되었습니다.",
      );
    }
    await stateStore.remove(body.uploadId, body.objectKey);
    if (state.reservationId) {
      await settleUploadReservation(
        ports.reservations(),
        state.reservationId,
        ports.invalidateUsage,
      );
    }
    return data;
  } catch (error) {
    throw toMultipartOperationError(
      error,
      "멀티파트 업로드 완료 처리에 실패했습니다.",
    );
  }
};

/** 원격 멀티파트 업로드를 중단하고 로컬 상태와 용량 예약을 정리한다. */
export const abortTrackedMultipartUpload = async (
  ports: UploadPorts,
  input: {
    actor: Pick<Actor, "id" | "role">;
    uploadId: string;
    objectKey: string;
  },
): Promise<void> => {
  const { actor, ...body } = input;
  assertMultipartOwnership({ actor, objectKey: body.objectKey });

  try {
    const { state, stateStore } = await requireActiveMultipartSession(ports, {
      actor,
      uploadId: body.uploadId,
      objectKey: body.objectKey,
    });

    await abortAndReleaseMultipartUpload({
      presign: ports.presign,
      reservations: ports.reservations,
      isNoSuchMultipartUploadError: ports.isNoSuchMultipartUploadError,
      stateStore,
      state: {
        uploadId: body.uploadId,
        objectKey: body.objectKey,
        reservationId: state.reservationId,
      },
      keepStateOnAbortFailure: false,
      invalidateUsage: ports.invalidateUsage,
    });
  } catch (error) {
    throw toMultipartOperationError(
      error,
      "멀티파트 업로드 중단 처리에 실패했습니다.",
    );
  }
};
