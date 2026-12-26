import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SINGLE_UPLOAD_GRANT_TTL_MS,
  holdCapacityForDeletedUploads,
  reserveStorageCapacityForUpload,
} from "../features/uploads/upload-capacity.service";
import { createMemoryUploadReservationStore } from "../features/uploads/upload-reservation";
import type { UploadReservationStore } from "../features/uploads/upload.model";

const MIB = 1024 * 1024;
const ACTOR = "manager-1";

const reserve = (store: UploadReservationStore, sizeMib: number) =>
  reserveStorageCapacityForUpload(
    {
      reservations: () => store,
      readTotalUsageBytes: async () => ({
        totalUsageBytes: 0,
        complete: true,
        observedAt: Date.now(),
      }),
    },
    {
      actorId: ACTOR,
      fileSize: sizeMib * MIB,
      grantTtlMs: SINGLE_UPLOAD_GRANT_TTL_MS,
      capacityTtlMs: 24 * 60 * 60 * 1000,
    },
  );
const removeUpload = (
  store: UploadReservationStore,
  name: string,
  sizeMib: number,
  uploadedAt: number,
) =>
  holdCapacityForDeletedUploads(
    store,
    [
      {
        key: `activities/${ACTOR}/detail/${name}.jpg`,
        size: sizeMib * MIB,
        uploadedAt,
      },
    ],
    ACTOR,
  );

describe("지운 파일의 용량 때문에 업로드가 막힐 때의 안내", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // 한국 시간 오후 2시 30분
    vi.setSystemTime(new Date("2030-01-01T05:30:00.000Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("필요한 만큼 용량이 돌아오는 시각을 알려 주고, 그 시각에는 올릴 수 있다", async () => {
    const store = createMemoryUploadReservationStore();
    const now = Date.now();
    // 62분 뒤에 풀린다: 3시 12분, 3시 22분 30초, 3시 32분
    await removeUpload(store, "a", 200, now - 20 * 60_000);
    await removeUpload(store, "b", 400, now - 9.5 * 60_000);
    await removeUpload(store, "c", 400, now);

    // 24MiB가 남아 있다. 600MiB는 a와 b가 풀려야 올릴 수 있다.
    await expect(reserve(store, 600)).rejects.toMatchObject({
      httpStatus: 409,
      message: expect.stringMatching(/지운 파일.*오후 3:23/),
    });

    vi.setSystemTime(new Date("2030-01-01T06:23:00.000Z"));
    await expect(reserve(store, 600)).resolves.toBeDefined();
  });

  it("지운 파일과 상관없으면 원래 안내를 그대로 보낸다", async () => {
    const store = createMemoryUploadReservationStore();
    await removeUpload(store, "a", 1, Date.now());
    for (let index = 0; index < 10; index += 1) {
      await reserve(store, 1);
    }

    await expect(reserve(store, 1)).rejects.toMatchObject({
      httpStatus: 409,
      message: "동시에 예약할 수 있는 업로드 수 또는 용량을 초과했습니다.",
    });
  });

  it("진행 중인 업로드가 끝나야 하는 경우에도 원래 안내를 보낸다", async () => {
    const store = createMemoryUploadReservationStore();
    await removeUpload(store, "a", 100, Date.now());
    await reserve(store, 800);

    await expect(reserve(store, 500)).rejects.toMatchObject({
      message: "동시에 예약할 수 있는 업로드 수 또는 용량을 초과했습니다.",
    });
  });
});
