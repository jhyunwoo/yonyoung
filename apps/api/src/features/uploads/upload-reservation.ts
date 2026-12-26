import { R2_STORAGE_LIMIT_BYTES } from "../../platform/storage/r2-usage";
import {
  DELETED_UPLOAD_HOLD_ID_PREFIX,
  UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR,
  UPLOAD_RESERVATION_OBSERVATION_MAX_AGE_MS,
  UploadReservationLimitError,
  UploadStorageCapacityError,
  type UploadReservation,
  type UploadReservationStore,
} from "./upload.model";

export { UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR };
export const UPLOAD_RESERVATION_MAX_ACTIVE_PER_ACTOR = 10;
export const UPLOAD_RESERVATION_EXPIRED_CLEANUP_LIMIT = 100;
export const UPLOAD_RESERVATION_CLEANUP_GRACE_MS = 60 * 1000;

export class UploadReservationObservationStaleError extends Error {
  constructor() {
    super("스토리지 사용량 관측이 만료되어 업로드를 차단했습니다.");
    this.name = "UploadReservationObservationStaleError";
  }
}

type UploadReservationDatabase = Pick<D1Database, "prepare">;

type UploadReservationRow = {
  id: string;
  actor_id: string;
  file_size: number;
  observed_used_bytes: number;
  observed_at: number;
  grant_expires_at: number;
  expires_at: number;
};

const toReservation = (row: UploadReservationRow): UploadReservation => ({
  id: row.id,
  actorId: row.actor_id,
  fileSize: Number(row.file_size),
  observedUsedBytes: Number(row.observed_used_bytes),
  observedAt: Number(row.observed_at),
  grantExpiresAt: Number(row.grant_expires_at),
  expiresAt: Number(row.expires_at),
});

const constraintMessage = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).toUpperCase();

export const createD1UploadReservationStore = (
  database: UploadReservationDatabase,
): UploadReservationStore => {
  const assertActorCapacity = async (
    actorId: string,
    fileSize: number,
    now: number,
  ) => {
    const active = await database
      .prepare(
        `
          SELECT
            SUM(CASE WHEN grant_expires_at > ? THEN 1 ELSE 0 END) AS count,
            COALESCE(SUM(file_size), 0) AS reserved_bytes
          FROM upload_reservations
          WHERE actor_id = ? AND expires_at > ?
        `,
      )
      .bind(now, actorId, now)
      .first<{ count: number; reserved_bytes: number }>();
    if (
      Number(active?.count ?? 0) >= UPLOAD_RESERVATION_MAX_ACTIVE_PER_ACTOR ||
      Number(active?.reserved_bytes ?? 0) + fileSize >
        UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR
    ) {
      throw new UploadReservationLimitError();
    }
  };

  return {
    assertActorCapacity,

    async reserve(reservation) {
      const now = Date.now();
      await database
        .prepare(
          `
          DELETE FROM upload_reservations
          WHERE id IN (
            SELECT id
            FROM upload_reservations
            WHERE expires_at <= ?
            ORDER BY expires_at ASC
            LIMIT ?
          )
          `,
        )
        .bind(
          now - UPLOAD_RESERVATION_CLEANUP_GRACE_MS,
          UPLOAD_RESERVATION_EXPIRED_CLEANUP_LIMIT,
        )
        .run();

      try {
        const result = await database
          .prepare(
            `
            INSERT INTO upload_reservations (
              id,
              actor_id,
              file_size,
              observed_used_bytes,
              observed_at,
              grant_expires_at,
              expires_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            `,
          )
          .bind(
            reservation.id,
            reservation.actorId,
            reservation.fileSize,
            reservation.observedUsedBytes,
            reservation.observedAt,
            reservation.grantExpiresAt,
            reservation.expiresAt,
          )
          .run();

        if ((result as { success?: boolean }).success === false) {
          throw new Error("upload reservation failed");
        }
      } catch (error) {
        const message = constraintMessage(error);
        if (message.includes("UPLOAD_ACTIVE_RESERVATION_LIMIT")) {
          throw new UploadReservationLimitError();
        }
        if (message.includes("UPLOAD_STORAGE_CAPACITY_EXCEEDED")) {
          throw new UploadStorageCapacityError();
        }
        if (message.includes("UPLOAD_RESERVATION_OBSERVATION_STALE")) {
          throw new UploadReservationObservationStaleError();
        }
        throw error;
      }
    },

    async get(id) {
      const row = await database
        .prepare(
          `
          SELECT
            id,
            actor_id,
            file_size,
            observed_used_bytes,
            observed_at,
            grant_expires_at,
            expires_at
          FROM upload_reservations
          WHERE id = ?
          LIMIT 1
          `,
        )
        .bind(id)
        .first<UploadReservationRow>();
      return row ? toReservation(row) : null;
    },

    async listActive(actorId, now) {
      const { results } = await database
        .prepare(
          `
          SELECT
            id,
            actor_id,
            file_size,
            observed_used_bytes,
            observed_at,
            grant_expires_at,
            expires_at
          FROM upload_reservations
          WHERE actor_id = ? AND expires_at > ?
          `,
        )
        .bind(actorId, now)
        .all<UploadReservationRow>();
      return results.map(toReservation);
    },

    async remove(id) {
      await database
        .prepare("DELETE FROM upload_reservations WHERE id = ?")
        .bind(id)
        .run();
    },

    async settle(id, expiresAt) {
      // 정산은 업로드가 끝났다는 뜻이다. 용량은 정산 유예 동안 계속 점유하되,
      // 동시 예약 슬롯(grant)은 즉시 반납해야 다음 업로드가 막히지 않는다.
      await database
        .prepare(
          `
          UPDATE upload_reservations
          SET expires_at = ?, grant_expires_at = MIN(grant_expires_at, ?)
          WHERE id = ?
          `,
        )
        .bind(expiresAt, Date.now(), id)
        .run();
    },

    async holdUntilGrantExpiry(id, now, graceMs) {
      // SQLite는 SET 우변을 갱신 전 값으로 계산하므로 expires_at은 원래 grant 만료 기준이다.
      await database
        .prepare(
          `
          UPDATE upload_reservations
          SET expires_at = grant_expires_at + ?, grant_expires_at = ?
          WHERE id = ? AND grant_expires_at > ?
          `,
        )
        .bind(graceMs, now, id, now)
        .run();
    },

    async convertToDeletedUploadHold(id, now, expiresAt) {
      const converted = await database
        .prepare(
          `
          UPDATE upload_reservations
          SET
            id = ? || id,
            expires_at = ?,
            grant_expires_at = MIN(grant_expires_at, ?)
          WHERE id = ? AND expires_at > ?
          RETURNING id
          `,
        )
        .bind(DELETED_UPLOAD_HOLD_ID_PREFIX, expiresAt, now, id, now)
        .first<{ id: string }>();
      return converted !== null;
    },
  };
};

export const createMemoryUploadReservationStore =
  (): UploadReservationStore => {
    const reservations = new Map<string, UploadReservation>();

    const removeExpired = (now: number) => {
      for (const [id, existing] of reservations) {
        if (existing.expiresAt <= now - UPLOAD_RESERVATION_CLEANUP_GRACE_MS) {
          reservations.delete(id);
        }
      }
    };

    const assertActorCapacity = async (
      actorId: string,
      fileSize: number,
      now: number,
    ) => {
      removeExpired(now);
      const actorReservations = [...reservations.values()].filter(
        (candidate) =>
          candidate.actorId === actorId && candidate.expiresAt > now,
      );
      const activeForActor = actorReservations.filter(
        (candidate) => candidate.grantExpiresAt > now,
      ).length;
      const reservedBytesForActor = actorReservations.reduce(
        (total, candidate) => total + candidate.fileSize,
        0,
      );
      if (
        activeForActor >= UPLOAD_RESERVATION_MAX_ACTIVE_PER_ACTOR ||
        reservedBytesForActor + fileSize >
          UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR
      ) {
        throw new UploadReservationLimitError();
      }
    };

    return {
      assertActorCapacity,

      async reserve(reservation) {
        const now = Date.now();
        removeExpired(now);
        if (
          reservation.observedAt <
            now - UPLOAD_RESERVATION_OBSERVATION_MAX_AGE_MS ||
          reservation.observedAt > now + 5_000
        ) {
          throw new UploadReservationObservationStaleError();
        }
        const active = [...reservations.values()].filter(
          (candidate) => candidate.expiresAt > reservation.observedAt,
        );
        await assertActorCapacity(
          reservation.actorId,
          reservation.fileSize,
          now,
        );

        const reservedBytes = active.reduce(
          (total, candidate) => total + candidate.fileSize,
          0,
        );
        if (
          reservation.observedUsedBytes + reservedBytes + reservation.fileSize >
          R2_STORAGE_LIMIT_BYTES
        ) {
          throw new UploadStorageCapacityError();
        }

        if (reservations.has(reservation.id)) {
          throw new Error("SQLITE_CONSTRAINT: duplicate upload reservation");
        }
        reservations.set(reservation.id, { ...reservation });
      },

      async get(id) {
        const reservation = reservations.get(id);
        return reservation ? { ...reservation } : null;
      },

      async listActive(actorId, now) {
        return [...reservations.values()].filter(
          (candidate) =>
            candidate.actorId === actorId && candidate.expiresAt > now,
        );
      },

      async remove(id) {
        reservations.delete(id);
      },

      async settle(id, expiresAt) {
        const reservation = reservations.get(id);
        if (reservation) {
          reservations.set(id, {
            ...reservation,
            expiresAt,
            grantExpiresAt: Math.min(reservation.grantExpiresAt, Date.now()),
          });
        }
      },

      async holdUntilGrantExpiry(id, now, graceMs) {
        const reservation = reservations.get(id);
        if (reservation && reservation.grantExpiresAt > now) {
          reservations.set(id, {
            ...reservation,
            expiresAt: reservation.grantExpiresAt + graceMs,
            grantExpiresAt: now,
          });
        }
      },

      async convertToDeletedUploadHold(id, now, expiresAt) {
        const reservation = reservations.get(id);
        if (!reservation || reservation.expiresAt <= now) {
          return false;
        }
        const holdId = `${DELETED_UPLOAD_HOLD_ID_PREFIX}${id}`;
        reservations.delete(id);
        reservations.set(holdId, {
          ...reservation,
          id: holdId,
          expiresAt,
          grantExpiresAt: Math.min(reservation.grantExpiresAt, now),
        });
        return true;
      },
    };
  };
