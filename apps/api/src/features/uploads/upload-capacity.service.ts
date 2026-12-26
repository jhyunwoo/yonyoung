import {
  PRESIGNED_URL_EXPIRES_IN_SECONDS,
  isUploadObjectKeyPrefixOwnedBy,
  parseManagedObjectKey,
} from "../../shared/storage/object-keys";
import {
  DELETED_UPLOAD_HOLD_ID_PREFIX,
  UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR,
  UPLOAD_RESERVATION_OBSERVATION_MAX_AGE_MS,
  UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS,
  UploadReservationLimitError,
  UploadStorageCapacityError,
  type UploadPorts,
  type UploadReservationStore,
} from "./upload.model";
import { AppError } from "../../shared/errors/AppError";
import { logger } from "../../shared/logging/logger";

// Direct PUT has no application completion callback, so retain its capacity
// substantially longer than the one-hour signature. Incomplete R2 multipart
// uploads are retained for seven days by default; keep their reservation for
// an extra day unless an explicit abort/completion releases it first.
export const SINGLE_UPLOAD_CAPACITY_RESERVATION_TTL_MS = 24 * 60 * 60 * 1000;
export const MULTIPART_UPLOAD_CAPACITY_RESERVATION_TTL_MS =
  8 * 24 * 60 * 60 * 1000;
export const SINGLE_UPLOAD_GRANT_TTL_MS =
  PRESIGNED_URL_EXPIRES_IN_SECONDS * 1000;

export type ActiveUploadReservation = {
  id: string;
  store: UploadReservationStore;
};

const KOREAN_TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * 방금 지운 파일의 용량 때문에 한도에 걸렸으면 언제 다시 올릴 수 있는지 알려 준다.
 * 동시 업로드 수나 진행 중인 업로드 때문이면 원래 안내를 그대로 쓴다.
 */
const readLimitMessage = async (
  store: UploadReservationStore,
  input: { actorId: string; fileSize: number },
  error: UploadReservationLimitError,
): Promise<string> => {
  const now = Date.now();
  const active = await store.listActive(input.actorId, now).catch(() => []);
  let requiredBytes = active.reduce(
    (total, reservation) => total + reservation.fileSize,
    input.fileSize,
  );
  if (requiredBytes <= UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR) {
    return error.message;
  }

  // 슬롯을 반납한 예약만 정해진 시각에 풀린다.
  const releasing = active
    .filter((reservation) => reservation.grantExpiresAt <= now)
    .sort((a, b) => a.expiresAt - b.expiresAt);
  let waitsForDeletedUpload = false;
  for (const reservation of releasing) {
    waitsForDeletedUpload ||= reservation.id.startsWith(
      DELETED_UPLOAD_HOLD_ID_PREFIX,
    );
    requiredBytes -= reservation.fileSize;
    if (requiredBytes <= UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR) {
      const availableAt = Math.ceil(reservation.expiresAt / 60_000) * 60_000;
      return waitsForDeletedUpload
        ? `최근에 올렸다가 지운 파일의 용량이 아직 돌아오지 않았습니다. ${KOREAN_TIME.format(availableAt)} 이후에 다시 올려 주세요.`
        : error.message;
    }
  }
  return error.message;
};

/**
 * 업로드 URL을 내주기 전에 버킷 용량을 선점한다. 용량 상태를 확신할 수 없으면
 * 업로드를 허용하지 않는다(fail-closed) — 한도를 넘긴 채로 발급하면 되돌릴 방법이 없다.
 */
export const reserveStorageCapacityForUpload = async (
  ports: Pick<UploadPorts, "reservations" | "readTotalUsageBytes">,
  input: {
    actorId: string;
    fileSize: number;
    grantTtlMs: number;
    capacityTtlMs: number;
    /** 예약 ID. 단일 업로드는 객체 키 앞부분을 넘겨 예약과 객체를 묶는다. */
    id?: string;
  },
): Promise<ActiveUploadReservation> => {
  let store: UploadReservationStore;
  try {
    store = ports.reservations();
    await store.assertActorCapacity(input.actorId, input.fileSize, Date.now());
  } catch (error) {
    if (error instanceof UploadReservationLimitError) {
      throw AppError.conflict(
        await readLimitMessage(ports.reservations(), input, error),
      );
    }
    throw AppError.internalWithReason(
      "업로드 용량 예약 상태를 확인할 수 없어 업로드를 차단했습니다.",
    );
  }

  let observedUsedBytes: number;
  let observedAt: number;
  try {
    const usageScan = await ports.readTotalUsageBytes();
    // 부분 스캔 합계는 실제 사용량의 하한값이므로 한도 판정에 쓸 수 없다.
    if (!usageScan.complete) {
      throw AppError.internalWithReason(
        "버킷 저장공간 사용량을 모두 확인하지 못해 업로드를 차단했습니다.",
      );
    }
    observedUsedBytes = usageScan.totalUsageBytes;
    // 사용량은 캐시를 거쳐 올 수 있다. 요청 시각을 관측 시각으로 기록하면 D1 신선도
    // 트리거가 항상 통과해, 오래된 수치로 10GB 한도를 판정하게 된다.
    observedAt = usageScan.observedAt;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw AppError.internalWithReason(
      "버킷 저장공간 사용량을 확인할 수 없어 업로드를 차단했습니다.",
    );
  }

  if (!Number.isSafeInteger(observedUsedBytes) || observedUsedBytes < 0) {
    throw AppError.internalWithReason(
      "버킷 저장공간 사용량 응답이 올바르지 않아 업로드를 차단했습니다.",
    );
  }
  if (
    !Number.isFinite(observedAt) ||
    observedAt > Date.now() + 5_000 ||
    Date.now() - observedAt > UPLOAD_RESERVATION_OBSERVATION_MAX_AGE_MS
  ) {
    throw AppError.internalWithReason(
      "버킷 저장공간 확인 시간이 초과되어 업로드를 차단했습니다.",
    );
  }

  const id = input.id ?? crypto.randomUUID();
  const now = Date.now();
  try {
    await store.reserve({
      id,
      actorId: input.actorId,
      fileSize: input.fileSize,
      observedUsedBytes,
      observedAt,
      grantExpiresAt: now + input.grantTtlMs,
      expiresAt: now + input.capacityTtlMs,
    });
    return { id, store };
  } catch (error) {
    if (error instanceof UploadReservationLimitError) {
      throw AppError.conflict(await readLimitMessage(store, input, error));
    }
    if (error instanceof UploadStorageCapacityError) {
      throw AppError.payloadTooLarge(error.message);
    }
    throw AppError.internalWithReason(
      "업로드 용량 예약을 생성할 수 없어 업로드를 차단했습니다.",
    );
  }
};

export const releaseUploadReservation = async (
  reservation: ActiveUploadReservation,
): Promise<void> => {
  await reservation.store.remove(reservation.id).catch(() => undefined);
};

export const settleUploadReservation = async (
  store: UploadReservationStore,
  reservationId: string,
  /** 주면 정산 뒤 캐시된 버킷 사용량을 버린다. */
  invalidateUsage?: () => Promise<void>,
): Promise<void> => {
  await store
    .settle(reservationId, Date.now() + UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS)
    .catch(() => undefined);

  // 정산은 업로드가 실제로 용량을 소비했다는 뜻이므로 캐시된 사용량을 버린다.
  // 캐시 무효화 실패가 정산 응답을 깨뜨려서는 안 된다.
  if (invalidateUsage) {
    try {
      await invalidateUsage();
    } catch {
      // 무시한다.
    }
  }
};

/**
 * 업로드된 객체를 확인하지 못한 단일 업로드 정산. presigned URL은 만료 전까지 계속 쓸 수
 * 있으므로, 클라이언트가 실패나 완료를 알려 왔다는 이유만으로 용량을 풀면 URL을 쌓아 두었다가
 * 한꺼번에 올려 한도를 넘길 수 있다. 슬롯만 반납하고 용량은 URL 만료까지 잡아 둔다.
 */
export const holdUploadReservationUntilUrlExpiry = async (
  store: UploadReservationStore,
  reservationId: string,
): Promise<void> => {
  await store.holdUntilGrantExpiry(
    reservationId,
    Date.now(),
    UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS,
  );
};

export type DeletedUpload = { key: string; size: number; uploadedAt: number };

/** URL은 올리기 전에 발급되므로, 올린 시각에 URL 수명을 더하면 URL은 이미 만료된 뒤다. */
const deletedUploadHoldUntil = (object: DeletedUpload): number =>
  object.uploadedAt +
  SINGLE_UPLOAD_GRANT_TTL_MS +
  UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS;

/** 한 회원이 올린 객체들의 용량을 한도에 들어가는 만큼 잡고, 잡은 키를 `held`에 더한다. */
const holdCapacityForActor = async (
  store: UploadReservationStore,
  actorId: string,
  objects: readonly DeletedUpload[],
  held: Set<string>,
): Promise<void> => {
  const now = Date.now();
  const active = await store.listActive(actorId, now);
  let reservedBytes = active.reduce(
    (total, reservation) => total + reservation.fileSize,
    0,
  );

  const fitting: DeletedUpload[] = [];
  for (const object of objects) {
    // 이 객체의 업로드 예약이 살아 있으면 이미 같은 용량을 세고 있다. 그 예약을 이어 받는다.
    const own = active.find(({ id }) => object.key.startsWith(`${id}-`));
    if (
      own &&
      (await store.convertToDeletedUploadHold(
        own.id,
        now,
        deletedUploadHoldUntil(object),
      ))
    ) {
      held.add(object.key);
    } else if (
      reservedBytes + object.size <=
      UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR
    ) {
      reservedBytes += object.size;
      fitting.push(object);
    }
  }
  if (fitting.length === 0) {
    return;
  }

  const id = `${DELETED_UPLOAD_HOLD_ID_PREFIX}${crypto.randomUUID()}`;
  // 지운 만큼 버킷 사용량이 줄어 합계는 그대로다. 그래서 버킷 사용량은 0으로 두고
  // 회원별 한도만 적용받는다.
  await store.reserve({
    id,
    actorId,
    fileSize: fitting.reduce((total, object) => total + object.size, 0),
    observedUsedBytes: 0,
    observedAt: now,
    grantExpiresAt: now + UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS,
    expiresAt: now + 2 * UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS,
  });
  // 새 업로드가 아니므로 동시 예약 슬롯은 바로 반납한다.
  await store.settle(id, Math.max(...fitting.map(deletedUploadHoldUntil)));
  for (const object of fitting) {
    held.add(object.key);
  }
};

/**
 * 지우려는 객체 가운데 업로드 URL이 아직 살아 있을 수 있는 것의 크기를 예약으로 잡고,
 * 지워도 되는 키를 돌려준다. presigned URL은 만료 전까지 몇 번이든 쓸 수 있어, 그냥 지우면
 * 지운 뒤 같은 URL로 다시 올려 회원별·버킷 한도를 모두 넘길 수 있다.
 * 용량을 잡지 못했을 때 삭제를 미루는 것은 올린 사람이 스스로 지울 때뿐이다. 한도는 올린
 * 사람이 채울 수 있으므로, 다른 사람의 삭제까지 미루면 지워야 할 파일을 계속 공개해 둘 수 있다.
 * 미룬 객체는 사용량에 그대로 잡히고, 고아 정리가 나중에 지운다.
 */
export const holdCapacityForDeletedUploads = async (
  store: UploadReservationStore,
  objects: readonly DeletedUpload[],
  deletedBy: string | null,
): Promise<string[]> => {
  const now = Date.now();
  const liveByActor = new Map<string, DeletedUpload[]>();
  for (const object of objects) {
    const actorId = parseManagedObjectKey(object.key)?.actorId;
    if (actorId && deletedUploadHoldUntil(object) > now) {
      liveByActor.set(actorId, [...(liveByActor.get(actorId) ?? []), object]);
    }
  }

  const keptKeys = new Set<string>();
  for (const [actorId, live] of liveByActor) {
    const held = new Set<string>();
    let reason = "over_limit";
    try {
      await holdCapacityForActor(store, actorId, live, held);
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }

    const unheld = live.filter((object) => !held.has(object.key));
    if (unheld.length === 0) {
      continue;
    }
    const isUploader = actorId === deletedBy;
    if (isUploader) {
      unheld.forEach((object) => keptKeys.add(object.key));
    }
    logger.warn({
      event: "upload.delete.capacity_hold_failed",
      objectCount: unheld.length,
      deleted: !isUploader,
      reason,
    });
  }
  return objects.map(({ key }) => key).filter((key) => !keptKeys.has(key));
};

/**
 * 단일 PUT 업로드에는 R2가 알려주는 완료 신호가 없다. 정산 호출이 없으면 예약이
 * presign 서명 수명(1시간) 내내 동시 예약 슬롯을 붙들어, 업로드가 모두 성공해도
 * 같은 사용자가 시간당 10건에서 막힌다. 클라이언트가 업로드 종료를 알려준다.
 * 슬롯은 알림만으로 반납하지만, 용량은 객체가 확인될 때만 일찍 푼다.
 */
export const settleSingleUpload = async (
  ports: Pick<
    UploadPorts,
    "reservations" | "findUploadedObjectSize" | "invalidateUsage"
  >,
  input: {
    actorId: string;
    reservationId: string;
    outcome: "completed" | "aborted";
  },
): Promise<void> => {
  const store = ports.reservations();
  const reservation = await store.get(input.reservationId);
  // 만료 회수나 재시도로 이미 사라졌을 수 있다. 정산은 멱등이어야 한다.
  if (!reservation) {
    return;
  }
  if (reservation.actorId !== input.actorId) {
    throw AppError.forbidden();
  }

  // outcome은 클라이언트의 주장일 뿐이다. 용량을 일찍 풀어도 되는지는 이 예약이 내준
  // 객체가 예약한 크기로 실제 올라왔는지로만 판단한다. 올라온 뒤에는 같은 URL로 같은 키를
  // 같은 크기로 덮어쓸 수밖에 없어 사용량이 더 늘지 않는다. 그 객체를 지울 때는
  // holdCapacityForDeletedUploads가 용량을 다시 잡는다.
  let uploadedSize: number | null = null;
  let lookupFailed = false;
  const isBoundToObjectKey = isUploadObjectKeyPrefixOwnedBy(
    reservation.id,
    input.actorId,
  );
  if (isBoundToObjectKey) {
    try {
      uploadedSize = await ports.findUploadedObjectSize(`${reservation.id}-`);
    } catch {
      lookupFailed = true;
    }
  }

  if (uploadedSize === reservation.fileSize) {
    await settleUploadReservation(store, reservation.id, ports.invalidateUsage);
  } else {
    // 성공했다는 업로드를 확인하지 못하면 용량이 URL 만료까지 잡혀 사용자가 한도에 일찍
    // 닿는다. 응답으로는 드러나지 않으므로 원인을 로그로 남긴다.
    if (input.outcome === "completed") {
      logger.warn({
        event: "upload.settle.unverified",
        reason: !isBoundToObjectKey
          ? "reservation_not_bound"
          : lookupFailed
            ? "lookup_failed"
            : uploadedSize === null
              ? "object_missing"
              : "size_mismatch",
        reservedBytes: reservation.fileSize,
        uploadedBytes: uploadedSize,
      });
    }
    await holdUploadReservationUntilUrlExpiry(store, reservation.id);
  }
};
