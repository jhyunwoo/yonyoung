import { describe, expect, it } from "vitest";
import {
  IDs,
  createActor,
  createPresignServiceMock,
  createTestApp,
  expectErrorCode,
  fn,
  readJson,
} from "./test-helpers";
import { MissingStorageConfigError } from "../shared/errors/storage-config-error";
import { UPLOAD_LIMITS } from "../shared/storage/object-keys";
import { R2_STORAGE_LIMIT_BYTES } from "../platform/storage/r2-usage";
import { createMemoryMultipartUploadStateStore } from "../features/uploads/multipart-state";
import { createMemoryUploadReservationStore } from "../features/uploads/upload-reservation";
import {
  MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT,
  MultipartUploadLimitError,
  type MultipartUploadState,
  type MultipartUploadStateStore,
  type UploadReservation,
  type UploadReservationStore,
} from "../features/uploads/upload.model";

const createActiveMultipartStateStore = async (
  overrides: Partial<MultipartUploadState> = {},
) => {
  const store = createMemoryMultipartUploadStateStore();
  await store.reserve({
    uploadId: "upload-id-1",
    objectKey: `activities/${IDs.manager}/detail/multipart-key`,
    actorId: IDs.manager,
    contentType: "image/png",
    fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
    partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
    maxPartNumber: 1,
    expiresAt: Date.now() + 60_000,
    ...overrides,
  });
  return store;
};

const createObservedUploadReservationStore = () => {
  const backingStore = createMemoryUploadReservationStore();
  const reservedIds: string[] = [];
  const removedIds: string[] = [];
  const settledIds: string[] = [];
  const heldIds: string[] = [];
  const store: UploadReservationStore = {
    assertActorCapacity: (actorId, fileSize, now) =>
      backingStore.assertActorCapacity(actorId, fileSize, now),
    async reserve(reservation: UploadReservation) {
      await backingStore.reserve(reservation);
      reservedIds.push(reservation.id);
    },
    get: (id) => backingStore.get(id),
    listActive: (actorId, now) => backingStore.listActive(actorId, now),
    convertToDeletedUploadHold: (id, now, expiresAt) =>
      backingStore.convertToDeletedUploadHold(id, now, expiresAt),
    async remove(id) {
      await backingStore.remove(id);
      removedIds.push(id);
    },
    async settle(id, expiresAt) {
      await backingStore.settle(id, expiresAt);
      settledIds.push(id);
    },
    async holdUntilGrantExpiry(id, now, graceMs) {
      await backingStore.holdUntilGrantExpiry(id, now, graceMs);
      heldIds.push(id);
    },
  };

  return { store, reservedIds, removedIds, settledIds, heldIds };
};

describe("upload presign routes",() => {
  const resourceRoutes = [
    {
      path: "/api/activities/presign/cover",
      role: "manager" as const,
      expected: { resource: "activities", slot: "cover" as const },
    },
    {
      path: "/api/activities/presign/detail",
      role: "manager" as const,
      expected: { resource: "activities", slot: "detail" as const },
    },
    {
      path: "/api/exhibitions/presign/cover",
      role: "manager" as const,
      expected: { resource: "exhibitions", slot: "cover" as const },
    },
    {
      path: "/api/exhibitions/presign/detail",
      role: "manager" as const,
      expected: { resource: "exhibitions", slot: "detail" as const },
    },
    {
      path: "/api/recruiting/presign/image",
      role: "vice_president" as const,
      expected: { resource: "notices", slot: "image" as const },
    },
    {
      path: "/api/graduation-snap/presign/image",
      role: "vice_president" as const,
      expected: { resource: "graduation-snap", slot: "image" as const },
    },
  ];

  describe("upload capacity reservations", () => {
    it("서로 다른 11명의 1GiB 커버 업로드 중 11번째를 presign 전에 차단한다", async () => {
      const reservationStore = createMemoryUploadReservationStore();
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "activities/cover-key",
        publicUrl: "https://cdn.example.com/activities/cover-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const presignService = createPresignServiceMock({ issuePresignedPutUrl });
      const oneGiB = 1024 * 1024 * 1024;

      for (let index = 0; index < 11; index += 1) {
        const actorId = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
        const app = createTestApp({
          actor: createActor("manager", actorId),
          presignService,
          readR2TotalUsageBytes: () => 0,
          uploadReservationStore: reservationStore,
        });
        const response = await app.request("/api/activities/presign/cover", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fileName: `cover-${index}.png`,
            contentType: "image/png",
            fileSize: oneGiB,
          }),
        });

        if (index < 10) {
          expect(response.status).toBe(201);
        } else {
          expect(response.status).toBe(413);
          await expectErrorCode(response, "BAD_REQUEST");
        }
      }

      expect(issuePresignedPutUrl).toHaveBeenCalledTimes(10);
    });

    /**
     * 사용량은 캐시를 거쳐 오므로 "언제 관측했는지"는 요청 시각이 아니라
     * 스캔 시각이어야 한다. 요청 시각을 기록하면 D1 신선도 트리거가 항상
     * 통과해 오래된 수치로 한도를 판정하게 된다.
     */
    const createCapturingReservationStore = () => {
      const backingStore = createMemoryUploadReservationStore();
      const reservations: UploadReservation[] = [];
      const store: UploadReservationStore = {
        assertActorCapacity: (actorId, fileSize, now) =>
          backingStore.assertActorCapacity(actorId, fileSize, now),
        async reserve(reservation) {
          reservations.push(reservation);
          await backingStore.reserve(reservation);
        },
        get: (id) => backingStore.get(id),
        listActive: (actorId, now) => backingStore.listActive(actorId, now),
        convertToDeletedUploadHold: (id, now, expiresAt) =>
          backingStore.convertToDeletedUploadHold(id, now, expiresAt),
        remove: (id) => backingStore.remove(id),
        settle: (id, expiresAt) => backingStore.settle(id, expiresAt),
        holdUntilGrantExpiry: (id, now, graceMs) =>
          backingStore.holdUntilGrantExpiry(id, now, graceMs),
      };
      return { store, reservations };
    };

    const usageScanAt = (observedAt: number, totalUsageBytes = 0) => ({
      totalUsageBytes,
      objectCount: 0,
      pages: 1,
      complete: true,
      elapsedMs: 0,
      observedAt,
    });

    const profilePresignService = () =>
      createPresignServiceMock({
        issuePresignedPutUrl: fn(async () => ({
          uploadUrl: "https://upload.example.com/signed",
          objectKey: "users/profile-key",
          publicUrl: "https://cdn.example.com/users/profile-key",
          requiredHeaders: { "Content-Type": "image/png" },
        })),
      });

    const presignProfile = (app: ReturnType<typeof createTestApp>) =>
      app.request("/api/users/presign/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "profile.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

    it("예약에는 요청 시각이 아니라 사용량을 실제로 관측한 시각을 기록한다", async () => {
      const captured = createCapturingReservationStore();
      const observedAt = Date.now() - 5_000;
      const app = createTestApp({
        actor: createActor("regular_member"),
        presignService: profilePresignService(),
        readR2TotalUsageBytes: () => usageScanAt(observedAt),
        uploadReservationStore: captured.store,
      });

      const response = await presignProfile(app);

      expect(response.status).toBe(201);
      expect(captured.reservations).toHaveLength(1);
      expect(captured.reservations[0]?.observedAt).toBe(observedAt);
    });

    it("관측 시각이 오래된 사용량으로는 용량 예약을 만들지 않는다", async () => {
      const captured = createCapturingReservationStore();
      const app = createTestApp({
        actor: createActor("regular_member"),
        presignService: profilePresignService(),
        // 캐시가 5분 전 수치를 돌려준 상황.
        readR2TotalUsageBytes: () => usageScanAt(Date.now() - 300_000),
        uploadReservationStore: captured.store,
      });

      const response = await presignProfile(app);

      expect(response.status).toBe(500);
    });

    it("단일 presign 발급 실패 시 생성한 용량 예약을 해제한다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const issuePresignedPutUrl = fn(async () => {
        throw new Error("presign failed");
      });
      const app = createTestApp({
        actor: createActor("regular_member", IDs.member),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
        uploadReservationStore: observedStore.store,
      });

      const response = await app.request("/api/users/presign/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "profile.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(500);
      expect(observedStore.reservedIds).toHaveLength(1);
      expect(observedStore.removedIds).toEqual(observedStore.reservedIds);
      expect(
        await observedStore.store.get(observedStore.reservedIds[0]),
      ).toBeNull();
    });

    it("멀티파트 초기화 실패 시 생성한 용량 예약을 해제한다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const initiateMultipartUpload = fn(async () => {
        throw new Error("multipart init failed");
      });
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        presignService: createPresignServiceMock({ initiateMultipartUpload }),
        uploadReservationStore: observedStore.store,
      });

      const response = await app.request(
        "/api/activities/multipart/detail/init",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fileName: "detail.png",
            contentType: "image/png",
            fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
          }),
        },
      );

      expect(response.status).toBe(500);
      expect(observedStore.reservedIds).toHaveLength(1);
      expect(observedStore.removedIds).toEqual(observedStore.reservedIds);
      expect(
        await observedStore.store.get(observedStore.reservedIds[0]),
      ).toBeNull();
    });

    it("명시적 멀티파트 abort 시 연결된 용량 예약을 해제한다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const reservationId = "abort-reservation";
      await observedStore.store.reserve({
        id: reservationId,
        actorId: IDs.manager,
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        observedUsedBytes: 0,
        observedAt: Date.now(),
        grantExpiresAt: Date.now() + 60_000,
        expiresAt: Date.now() + 120_000,
      });
      const stateStore = await createActiveMultipartStateStore({ reservationId });
      const abortMultipartUpload = fn(async () => undefined);
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        presignService: createPresignServiceMock({ abortMultipartUpload }),
        multipartUploadStateStore: stateStore,
        uploadReservationStore: observedStore.store,
      });

      const response = await app.request("/api/uploads/multipart/abort", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          uploadId: "upload-id-1",
          objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        }),
      });

      expect(response.status).toBe(204);
      expect(abortMultipartUpload).toHaveBeenCalledOnce();
      expect(observedStore.removedIds).toContain(reservationId);
      expect(await observedStore.store.get(reservationId)).toBeNull();
    });
  });

  describe("단일 업로드 정산", () => {
    const reserveFor = async (
      store: UploadReservationStore,
      id: string,
      actorId: string,
    ) => {
      await store.reserve({
        id,
        actorId,
        fileSize: 1024,
        observedUsedBytes: 0,
        observedAt: Date.now(),
        grantExpiresAt: Date.now() + 60_000,
        expiresAt: Date.now() + 120_000,
      });
    };

    const settleRequest = (
      app: ReturnType<typeof createTestApp>,
      body: unknown,
    ) =>
      app.request("/api/uploads/settle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });

    it("단일 presign 응답이 정산에 사용할 reservationId를 내려준다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        presignService: createPresignServiceMock({
          issuePresignedPutUrl: fn(async () => ({
            uploadUrl: "https://upload.example.com/signed",
            objectKey: "object-key",
            publicUrl: "https://cdn.example.com/object-key",
            requiredHeaders: { "Content-Type": "image/png" },
          })),
        }),
        uploadReservationStore: observedStore.store,
      });

      const response = await app.request("/api/activities/presign/detail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(201);
      const body = await readJson<{ data: { reservationId: string } }>(response);
      expect(observedStore.reservedIds).toContain(body.data.reservationId);
    });

    it("예약 ID를 발급한 객체 키의 앞부분으로 묶는다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "object-key",
        publicUrl: "https://cdn.example.com/object-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
        uploadReservationStore: observedStore.store,
      });

      const response = await app.request("/api/activities/presign/detail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      const body = await readJson<{ data: { reservationId: string } }>(response);
      const [{ fileId }] = issuePresignedPutUrl.mock.calls[0] as unknown as [
        { fileId: string },
      ];
      expect(fileId).toMatch(/^[0-9a-f-]{36}$/);
      expect(body.data.reservationId).toBe(
        `activities/${IDs.manager}/detail/${fileId}`,
      );
    });

    const BOUND_RESERVATION_ID = `activities/${IDs.manager}/detail/8f14e45f-ceea-467a-9575-9b5a4a4c1234`;
    const SETTLEMENT_GRACE_MS = 2 * 60 * 1000;

    it("올라온 객체가 예약한 크기로 확인되면 용량을 정산 유예 뒤에 푼다", async () => {
      const observedStore = createObservedUploadReservationStore();
      await reserveFor(observedStore.store, BOUND_RESERVATION_ID, IDs.manager);
      const lookedUpPrefixes: string[] = [];
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        uploadReservationStore: observedStore.store,
        overrides: {
          findUploadedObjectSize: async (_c, keyPrefix) => {
            lookedUpPrefixes.push(keyPrefix);
            return 1024;
          },
        },
      });

      const response = await settleRequest(app, {
        reservationId: BOUND_RESERVATION_ID,
        outcome: "completed",
      });

      expect(response.status).toBe(204);
      expect(lookedUpPrefixes).toEqual([`${BOUND_RESERVATION_ID}-`]);
      expect(observedStore.settledIds).toContain(BOUND_RESERVATION_ID);
      const settled = await observedStore.store.get(BOUND_RESERVATION_ID);
      expect(settled?.grantExpiresAt).toBeLessThanOrEqual(Date.now());
      expect(settled?.expiresAt).toBeLessThanOrEqual(
        Date.now() + SETTLEMENT_GRACE_MS,
      );
    });

    it.each(["completed", "aborted"] as const)(
      "객체가 없으면 %s라고 알려도 슬롯만 반납하고 용량은 URL 만료까지 잡아 둔다",
      async (outcome) => {
        const observedStore = createObservedUploadReservationStore();
        await reserveFor(observedStore.store, BOUND_RESERVATION_ID, IDs.manager);
        const before = await observedStore.store.get(BOUND_RESERVATION_ID);
        const app = createTestApp({
          actor: createActor("manager", IDs.manager),
          uploadReservationStore: observedStore.store,
          overrides: { findUploadedObjectSize: async () => null },
        });

        const response = await settleRequest(app, {
          reservationId: BOUND_RESERVATION_ID,
          outcome,
        });

        expect(response.status).toBe(204);
        expect(observedStore.removedIds).toEqual([]);
        expect(observedStore.settledIds).toEqual([]);
        const held = await observedStore.store.get(BOUND_RESERVATION_ID);
        expect(held?.grantExpiresAt).toBeLessThanOrEqual(Date.now());
        expect(held?.expiresAt).toBe(
          (before?.grantExpiresAt ?? 0) + SETTLEMENT_GRACE_MS,
        );
      },
    );

    it("정산을 반복해도 잡아 둔 용량이 일찍 풀리지 않는다", async () => {
      const observedStore = createObservedUploadReservationStore();
      await reserveFor(observedStore.store, BOUND_RESERVATION_ID, IDs.manager);
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        uploadReservationStore: observedStore.store,
        overrides: { findUploadedObjectSize: async () => null },
      });

      await settleRequest(app, {
        reservationId: BOUND_RESERVATION_ID,
        outcome: "aborted",
      });
      const first = await observedStore.store.get(BOUND_RESERVATION_ID);
      await settleRequest(app, {
        reservationId: BOUND_RESERVATION_ID,
        outcome: "completed",
      });
      const second = await observedStore.store.get(BOUND_RESERVATION_ID);

      expect(second?.expiresAt).toBe(first?.expiresAt);
      expect(second?.expiresAt).toBeGreaterThan(Date.now() + 30_000);
    });

    it("크기가 다른 객체나 조회 실패는 확인된 것으로 보지 않는다", async () => {
      for (const findUploadedObjectSize of [
        async () => 2048,
        async () => {
          throw new Error("r2 unavailable");
        },
      ]) {
        const observedStore = createObservedUploadReservationStore();
        await reserveFor(observedStore.store, BOUND_RESERVATION_ID, IDs.manager);
        const app = createTestApp({
          actor: createActor("manager", IDs.manager),
          uploadReservationStore: observedStore.store,
          overrides: { findUploadedObjectSize },
        });

        const response = await settleRequest(app, {
          reservationId: BOUND_RESERVATION_ID,
          outcome: "completed",
        });

        expect(response.status).toBe(204);
        expect(observedStore.settledIds).toEqual([]);
        expect(observedStore.heldIds).toEqual([BOUND_RESERVATION_ID]);
      }
    });

    it("객체 키에 묶이지 않은 예약 ID는 객체를 찾지 않고 용량을 잡아 둔다", async () => {
      const observedStore = createObservedUploadReservationStore();
      await reserveFor(observedStore.store, "legacy-id", IDs.manager);
      const findUploadedObjectSize = fn(async () => 1024);
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        uploadReservationStore: observedStore.store,
        overrides: { findUploadedObjectSize },
      });

      const response = await settleRequest(app, {
        reservationId: "legacy-id",
        outcome: "completed",
      });

      expect(response.status).toBe(204);
      expect(findUploadedObjectSize).not.toHaveBeenCalled();
      expect(observedStore.heldIds).toEqual(["legacy-id"]);
    });

    it("다른 사용자의 예약은 정산할 수 없다", async () => {
      const observedStore = createObservedUploadReservationStore();
      await reserveFor(observedStore.store, "not-mine", IDs.president);
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        uploadReservationStore: observedStore.store,
      });

      const response = await settleRequest(app, {
        reservationId: "not-mine",
        outcome: "completed",
      });

      expect(response.status).toBe(403);
      expect(observedStore.settledIds).not.toContain("not-mine");
      expect(await observedStore.store.get("not-mine")).not.toBeNull();
    });

    it("이미 사라진 예약 정산은 멱등 성공으로 처리한다", async () => {
      const observedStore = createObservedUploadReservationStore();
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
        uploadReservationStore: observedStore.store,
      });

      const response = await settleRequest(app, {
        reservationId: "gone",
        outcome: "completed",
      });

      expect(response.status).toBe(204);
    });

    it("인증되지 않은 정산 요청에 401을 반환한다", async () => {
      const app = createTestApp({ actor: null });

      const response = await settleRequest(app, {
        reservationId: "whatever",
        outcome: "completed",
      });

      expect(response.status).toBe(401);
    });

    it("정산 본문이 유효하지 않으면 400을 반환한다", async () => {
      const app = createTestApp({
        actor: createActor("manager", IDs.manager),
      });

      const response = await settleRequest(app, {
        reservationId: "whatever",
        outcome: "maybe",
      });

      expect(response.status).toBe(400);
    });
  });

  for (const route of resourceRoutes) {
    it(`${route.path}는 인증되지 않은 요청에 401을 반환한다`,async () => {
      const app = createTestApp({ actor: null });
      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(401);
      await expectErrorCode(response, "UNAUTHORIZED");
    });

    it(`${route.path}는 권한 없는 사용자에게 403을 반환한다`,async () => {
      const forbiddenRole = route.path.startsWith("/api/activities/")
        ? ("unverified" as const)
        : ("regular_member" as const);
      const issuePresignedPutUrl = fn(
async () => ({
          uploadUrl: "https://upload.example.com/signed",
          objectKey: "object-key",
          publicUrl: "https://cdn.example.com/object-key",
          requiredHeaders: { "Content-Type": "image/png" },
        }),
      );
      const app = createTestApp({
        actor: createActor(forbiddenRole),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(403);
      await expectErrorCode(response, "FORBIDDEN");
      expect(issuePresignedPutUrl).not.toHaveBeenCalled();
    });

    it(`${route.path}는 본문 검증 실패 시 400을 반환한다`,async () => {
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fileName: "" }),
      });

      expect(response.status).toBe(400);
      await expectErrorCode(response, "BAD_REQUEST");
    });

    it(`${route.path}는 JSON 본문이 깨졌으면 400을 반환한다`, async () => {
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
      });
      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{",
      });

      expect(response.status).toBe(400);
      expect(await response.text()).toContain("Malformed");
    });

    it(`${route.path}는 presign 생성 성공 시 201과 URL을 반환한다`,async () => {
      const issuePresignedPutUrl = fn(
async () => ({
          uploadUrl: "https://upload.example.com/signed",
          objectKey: "object-key",
          publicUrl: "https://cdn.example.com/object-key",
          requiredHeaders: { "Content-Type": "image/png" },
        }),
      );
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(201);
      const body = await readJson<{
        data: { uploadUrl: string; publicUrl: string };
      }>(response);
      expect(body.data.uploadUrl).toContain("upload.example.com");
      expect(body.data.publicUrl).toContain("cdn.example.com");
      expect(issuePresignedPutUrl).toHaveBeenCalledWith({
        actorId: IDs.manager,
        resource: route.expected.resource,
        slot: route.expected.slot,
        fileName: "cover.png",
        contentType: "image/png",
        fileSize: 1024,
        fileId: expect.any(String),
      });
    });

    it(`${route.path}는 버킷 10GB 한도 초과가 예상되면 413으로 업로드를 차단한다`, async () => {
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "object-key",
        publicUrl: "https://cdn.example.com/object-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
        readR2TotalUsageBytes: () => R2_STORAGE_LIMIT_BYTES - 512,
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(413);
      await expectErrorCode(response, "BAD_REQUEST");
      expect(issuePresignedPutUrl).not.toHaveBeenCalled();
    });

    it(`${route.path}는 버킷 사용량 확인 실패 시 500으로 업로드를 차단한다`, async () => {
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "object-key",
        publicUrl: "https://cdn.example.com/object-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
        readR2TotalUsageBytes: async () => {
          throw new Error("r2 usage unavailable");
        },
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(500);
      await expectErrorCode(response, "INTERNAL_ERROR");
      expect(issuePresignedPutUrl).not.toHaveBeenCalled();
    });

    it(`${route.path}는 사용량 스캔이 불완전하면 500으로 업로드를 차단한다`, async () => {
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "object-key",
        publicUrl: "https://cdn.example.com/object-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
        // 부분 스캔 결과는 한도 미만처럼 보여도 신뢰할 수 없다.
        readR2TotalUsageBytes: async () => ({
          totalUsageBytes: 1024,
          objectCount: 1,
          pages: 1,
          complete: false,
          elapsedMs: 0,
          observedAt: Date.now(),
        }),
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(500);
      await expectErrorCode(response, "INTERNAL_ERROR");
      expect(issuePresignedPutUrl).not.toHaveBeenCalled();
    });

    it(`${route.path}는 presign 서비스 예외 시 500을 반환한다`,async () => {
      const issuePresignedPutUrl = fn(
async () => {
          throw new Error("r2 unavailable");
        },
      );
      const app = createTestApp({
        actor: createActor(route.role, IDs.manager),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
      });

      const response = await app.request(route.path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(500);
      await expectErrorCode(response, "INTERNAL_ERROR");
    });
  }

  it("세션 조회 중 예외가 발생해도 500 대신 401을 반환한다", async () => {
    const app = createTestApp({
      actor: null,
      resolveActor: async () => {
        throw new Error("Network connection lost.");
      },
    });

    const response = await app.request("/api/activities/presign/cover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "cover.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
  });

  for (const path of [
    "/api/activities/presign/cover",
    "/api/activities/presign/detail",
  ]) {
    it(`${path}는 regular_member에게 403을 반환한다`, async () => {
      const issuePresignedPutUrl = fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "activities/object-key",
        publicUrl: "https://cdn.example.com/activities/object-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }));
      const app = createTestApp({
        actor: createActor("regular_member", IDs.member),
        presignService: createPresignServiceMock({ issuePresignedPutUrl }),
      });

      const response = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(403);
      await expectErrorCode(response, "FORBIDDEN");
      expect(issuePresignedPutUrl).not.toHaveBeenCalled();
    });
  }

  it("R2 설정 누락 에러는 내부 오류로 처리하되 상세 안내 메시지를 반환한다",async () => {
    const issuePresignedPutUrl = fn(
async () => {
        throw new MissingStorageConfigError([
          "R2_S3_ENDPOINT",
          "R2_ACCESS_KEY_ID",
        ]);
      },
    );
    const consoleSpy = fn();
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const originalConsoleError = console.error;
    console.error = consoleSpy;
    try {
      const response = await app.request("/api/activities/presign/cover", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "cover.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      });

      expect(response.status).toBe(500);
      const body = await readJson<{ error: { message: string } }>(response);
      expect(body.error.message).toContain("R2_*");
      expect(body.error.message).toContain("공개 URL 서명");
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      console.error = originalConsoleError;
    }
  });

  it("/api/users/presign/profile는 미인증(unverified) 사용자에게 403을 반환한다",async () => {
    const issuePresignedPutUrl = fn(
async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "users/profile-key",
        publicUrl: "https://cdn.example.com/users/profile-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }),
    );
    const app = createTestApp({
      actor: createActor("unverified", IDs.manager),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(issuePresignedPutUrl).not.toHaveBeenCalled();
  });

  it("/api/users/presign/profile는 인증되지 않은 요청에 401을 반환한다", async () => {
    const app = createTestApp({ actor: null });
    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
  });

  it("/api/users/presign/profile는 member 계열 사용자에게 허용된다",async () => {
    const issuePresignedPutUrl = fn(
async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "users/profile-key",
        publicUrl: "https://cdn.example.com/users/profile-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }),
    );
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(201);
    expect(issuePresignedPutUrl).toHaveBeenCalledWith({
      actorId: IDs.member,
      resource: "users",
      slot: "profile",
      fileName: "profile.png",
      contentType: "image/png",
      fileSize: 1024,
      fileId: expect.any(String),
    });
  });

  it("/api/users/presign/profile는 user update 권한이 있는 관리자에게 허용된다",async () => {
    const issuePresignedPutUrl = fn(
async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "users/profile-key",
        publicUrl: "https://cdn.example.com/users/profile-key",
        requiredHeaders: { "Content-Type": "image/png" },
      }),
    );
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(201);
    expect(issuePresignedPutUrl).toHaveBeenCalledWith({
      actorId: IDs.vicePresident,
      resource: "users",
      slot: "profile",
      fileName: "profile.png",
      contentType: "image/png",
      fileSize: 1024,
      fileId: expect.any(String),
    });
  });

  it("/api/users/presign/profile 본문이 유효하지 않으면 400을 반환한다",async () => {
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "" }),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
  });

  it("/api/users/presign/profile는 JSON 본문이 깨졌으면 400을 반환한다", async () => {
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
    });
    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    });

    expect(response.status).toBe(400);
    expect(await response.text()).toContain("Malformed");
  });

  it("/api/users/presign/profile는 presign 서비스 예외 시 500을 반환한다",async () => {
    const issuePresignedPutUrl = fn(
async () => {
        throw new Error("r2 unavailable");
      },
    );
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(500);
    await expectErrorCode(response, "INTERNAL_ERROR");
  });

  it("/api/users/presign/profile는 버킷 10GB 한도 초과가 예상되면 413으로 업로드를 차단한다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "users/profile-key",
      publicUrl: "https://cdn.example.com/users/profile-key",
      requiredHeaders: { "Content-Type": "image/png" },
    }));
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
      readR2TotalUsageBytes: () => R2_STORAGE_LIMIT_BYTES - 256,
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(issuePresignedPutUrl).not.toHaveBeenCalled();
  });

  it("/api/users/presign/profile는 스토리지 설정 누락 시 안내 메시지와 함께 500을 반환한다", async () => {
    const issuePresignedPutUrl = fn(async () => {
      throw new MissingStorageConfigError(["R2_BUCKET_NAME"]);
    });
    const app = createTestApp({
      actor: createActor("associate_member", IDs.member),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/users/presign/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(500);
    const body = await readJson<{ error: { message: string } }>(response);
    expect(body.error.message).toContain("R2_*");
  });

  it("단일 업로드는 허용 크기 초과 시 413을 반환한다", async () => {
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
    });

    const response = await app.request("/api/activities/presign/cover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "cover.png",
        contentType: "image/png",
        fileSize: 1024 * 1024 * 1024 + 1,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
  });

  it("프로필 이미지는 일반 회원도 올릴 수 있으므로 훨씬 낮은 크기 한도를 적용한다", async () => {
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({
        issuePresignedPutUrl: fn(async () => ({
          uploadUrl: "https://upload.example.com/signed",
          objectKey: "users/profile-key",
          publicUrl: "https://cdn.example.com/users/profile-key",
          requiredHeaders: { "Content-Type": "image/png" },
        })),
        initiateMultipartUpload: fn(async () => ({
          uploadId: "profile-upload-id",
          objectKey: `users/${IDs.member}/profile/profile-key`,
          publicUrl: "https://cdn.example.com/users/profile-key",
          partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
          maxPartNumber: 7,
        })),
      }),
    });
    const request = (path: string, fileSize: number) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "profile.png",
          contentType: "image/png",
          fileSize,
        }),
      });

    for (const path of [
      "/api/users/presign/profile",
      "/api/users/multipart/profile/init",
    ]) {
      expect(
        (await request(path, UPLOAD_LIMITS.maxProfileImageBytes)).status,
      ).toBe(201);
      const tooLarge = await request(
        path,
        UPLOAD_LIMITS.maxProfileImageBytes + 1,
      );
      expect(tooLarge.status).toBe(413);
      await expectErrorCode(tooLarge, "BAD_REQUEST");
    }
    expect(UPLOAD_LIMITS.maxProfileImageBytes).toBe(50 * 1024 * 1024);
  });

  it("단일 업로드는 허용되지 않은 content-type 요청을 거부한다", async () => {
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
    });

    const response = await app.request("/api/activities/presign/cover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "cover.svg",
        contentType: "image/svg+xml",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(415);
    await expectErrorCode(response, "BAD_REQUEST");
  });

  it("/api/graduation-snap/presign/image는 manager에게 403을 반환한다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "object-key",
      publicUrl: "https://cdn.example.com/object-key",
      requiredHeaders: { "Content-Type": "image/png" },
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/graduation-snap/presign/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "poster.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(issuePresignedPutUrl).not.toHaveBeenCalled();
  });

  it("/api/graduation-snap/presign/image는 문서 형식을 거부한다", async () => {
    const app = createTestApp({
      actor: createActor("president", IDs.president),
    });

    const response = await app.request("/api/graduation-snap/presign/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "poster.pdf",
        contentType: "application/pdf",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(415);
  });

  it("/api/recruiting/presign/image는 허용되지 않은 content-type 요청을 거부한다", async () => {
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
    });

    const response = await app.request("/api/recruiting/presign/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "notice.svg",
        contentType: "image/svg+xml",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(415);
    await expectErrorCode(response, "BAD_REQUEST");
  });

  it("/api/recruiting/presign/image는 허용 크기 초과 시 413을 반환한다", async () => {
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
    });

    const response = await app.request("/api/recruiting/presign/image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "notice.png",
        contentType: "image/png",
        fileSize: 1024 * 1024 * 1024 + 1,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
  });

  it("멀티파트 업로드 init/part/complete/abort 경로가 정상 동작한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "upload-id-1",
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
      partSize: 8 * 1024 * 1024,
      maxPartNumber: 2,
    }));
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part-1",
      requiredHeaders: {},
    }));
    const completeMultipartUpload = fn(async () => ({
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
    }));
    const abortMultipartUpload = fn(async () => undefined);

    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        initiateMultipartUpload,
        issueMultipartUploadPartUrl,
        completeMultipartUpload,
        abortMultipartUpload,
      }),
    });

    const initResponse = await app.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "large.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        }),
      },
    );
    expect(initResponse.status).toBe(201);
    expect(initiateMultipartUpload).toHaveBeenCalled();

    const partResponse = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });
    expect(partResponse.status).toBe(200);
    expect(issueMultipartUploadPartUrl).toHaveBeenCalled();

    const completeResponse = await app.request(
      "/api/uploads/multipart/complete",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          uploadId: "upload-id-1",
          objectKey: `activities/${IDs.manager}/detail/multipart-key`,
          parts: [
            { partNumber: 1, etag: '"etag-1"' },
            { partNumber: 2, etag: '"etag-2"' },
          ],
        }),
      },
    );
    expect(completeResponse.status).toBe(200);
    expect(completeMultipartUpload).toHaveBeenCalled();

    const secondInitResponse = await app.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "large-again.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        }),
      },
    );
    expect(secondInitResponse.status).toBe(201);

    const abortResponse = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      }),
    });
    expect(abortResponse.status).toBe(204);
    expect(abortMultipartUpload).toHaveBeenCalled();
  });

  it("멀티파트 part 요청은 본인 소유 objectKey가 아니면 403을 반환한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part-1",
      requiredHeaders: {},
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        issueMultipartUploadPartUrl,
      }),
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.otherUser}/detail/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("멀티파트 part 요청에서 objectKey 형식이 잘못되면 400을 반환한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part-1",
      requiredHeaders: {},
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: "invalid-object-key",
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("멀티파트 part 요청은 user profile objectKey에서 미인증 사용자 권한을 거부한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part-1",
      requiredHeaders: {},
    }));
    const app = createTestApp({
      actor: createActor("unverified", IDs.manager),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `users/${IDs.manager}/profile/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("멀티파트 part 요청은 user profile objectKey에서 member 계열 사용자를 허용한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part-1",
      requiredHeaders: {},
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
      multipartUploadStateStore: await createActiveMultipartStateStore({
        objectKey: `users/${IDs.member}/profile/multipart-key`,
        actorId: IDs.member,
      }),
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `users/${IDs.member}/profile/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(200);
    expect(issueMultipartUploadPartUrl).toHaveBeenCalledWith({
      uploadId: "upload-id-1",
      objectKey: `users/${IDs.member}/profile/multipart-key`,
      partNumber: 1,
      contentLength: UPLOAD_LIMITS.multipartPartSizeBytes,
    });
  });

  it("멀티파트 part 서비스 예외 시 500을 반환한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => {
      throw new Error("part failed");
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
      multipartUploadStateStore: await createActiveMultipartStateStore(),
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(500);
    await expectErrorCode(response, "INTERNAL_ERROR");
  });

  it("멀티파트 complete 요청에서 중복 partNumber가 있으면 422를 반환한다", async () => {
    const completeMultipartUpload = fn(async () => ({
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ completeMultipartUpload }),
      multipartUploadStateStore: await createActiveMultipartStateStore(),
    });

    const response = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        parts: [
          { partNumber: 1, etag: '"etag-1"' },
          { partNumber: 1, etag: '"etag-1-dup"' },
        ],
      }),
    });

    expect(response.status).toBe(422);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(completeMultipartUpload).not.toHaveBeenCalled();
  });

  it("멀티파트 complete 본문이 유효하지 않으면 400을 반환한다", async () => {
    const completeMultipartUpload = fn(async () => ({
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ completeMultipartUpload }),
    });

    const response = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(completeMultipartUpload).not.toHaveBeenCalled();
  });

  it("멀티파트 complete 서비스 예외 시 500을 반환한다", async () => {
    const completeMultipartUpload = fn(async () => {
      throw new Error("complete failed");
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ completeMultipartUpload }),
      multipartUploadStateStore: await createActiveMultipartStateStore(),
    });

    const response = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        parts: [{ partNumber: 1, etag: '"etag-1"' }],
      }),
    });

    expect(response.status).toBe(500);
    await expectErrorCode(response, "INTERNAL_ERROR");
  });

  it("이미 종료된 멀티파트 complete는 stale 상태를 제거하고 400을 반환한다", async () => {
    const completeMultipartUpload = fn(async () => {
      throw Object.assign(new Error("upload no longer exists"), {
        name: "NoSuchUpload",
        $fault: "client",
        $metadata: { httpStatusCode: 404 },
      });
    });
    const stateStore = await createActiveMultipartStateStore();
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ completeMultipartUpload }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        parts: [{ partNumber: 1, etag: '"etag-1"' }],
      }),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(
      await stateStore.get(
        "upload-id-1",
        `activities/${IDs.manager}/detail/multipart-key`,
      ),
    ).toBeNull();
  });

  it("멀티파트 abort 본문이 유효하지 않으면 400을 반환한다", async () => {
    const abortMultipartUpload = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ abortMultipartUpload }),
      multipartUploadStateStore: await createActiveMultipartStateStore(),
    });

    const response = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(abortMultipartUpload).not.toHaveBeenCalled();
  });

  it("멀티파트 abort 본인 소유가 아니면 403을 반환한다", async () => {
    const abortMultipartUpload = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ abortMultipartUpload }),
    });

    const response = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.otherUser}/detail/multipart-key`,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(abortMultipartUpload).not.toHaveBeenCalled();
  });

  it("멀티파트 abort 요청에서 objectKey 형식이 잘못되면 400을 반환한다", async () => {
    const abortMultipartUpload = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ abortMultipartUpload }),
    });

    const response = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: "invalid-object-key",
      }),
    });

    expect(response.status).toBe(400);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(abortMultipartUpload).not.toHaveBeenCalled();
  });

  it("멀티파트 abort 서비스 예외 시 500을 반환한다", async () => {
    const abortMultipartUpload = fn(async () => {
      throw new Error("abort failed");
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ abortMultipartUpload }),
      multipartUploadStateStore: await createActiveMultipartStateStore(),
    });

    const response = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      }),
    });

    expect(response.status).toBe(500);
    await expectErrorCode(response, "INTERNAL_ERROR");
  });

  it("이미 사라진 멀티파트 abort는 멱등 성공으로 처리하고 stale 상태를 제거한다", async () => {
    const abortMultipartUpload = fn(async () => {
      throw Object.assign(new Error("upload no longer exists"), {
        name: "NoSuchUpload",
        $fault: "client",
        $metadata: { httpStatusCode: 404 },
      });
    });
    const stateStore = await createActiveMultipartStateStore();
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ abortMultipartUpload }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      }),
    });

    expect(response.status).toBe(204);
    expect(
      await stateStore.get(
        "upload-id-1",
        `activities/${IDs.manager}/detail/multipart-key`,
      ),
    ).toBeNull();
  });

  it("멀티파트 상태가 없거나 파트 범위를 벗어난 요청을 거부한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part",
      requiredHeaders: {},
    }));
    const missingStateApp = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
    });
    const missingStateResponse = await missingStateApp.request(
      "/api/uploads/multipart/part",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          uploadId: "upload-id-1",
          objectKey: `activities/${IDs.manager}/detail/multipart-key`,
          partNumber: 1,
        }),
      },
    );
    expect(missingStateResponse.status).toBe(400);
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();

    const boundedState = await createActiveMultipartStateStore({
      fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      maxPartNumber: 2,
    });
    const boundedApp = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issueMultipartUploadPartUrl }),
      multipartUploadStateStore: boundedState,
    });
    const outOfRangeResponse = await boundedApp.request(
      "/api/uploads/multipart/part",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          uploadId: "upload-id-1",
          objectKey: `activities/${IDs.manager}/detail/multipart-key`,
          partNumber: 3,
        }),
      },
    );
    expect(outOfRangeResponse.status).toBe(422);
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("멀티파트 complete는 초기화 시 확정된 전체 파트 집합을 요구한다", async () => {
    const completeMultipartUpload = fn(async () => ({
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ completeMultipartUpload }),
      multipartUploadStateStore: await createActiveMultipartStateStore({
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        maxPartNumber: 2,
      }),
    });

    const response = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        parts: [{ partNumber: 1, etag: '"etag-1"' }],
      }),
    });

    expect(response.status).toBe(422);
    expect(completeMultipartUpload).not.toHaveBeenCalled();
  });

  it("만료된 멀티파트 상태는 원격 업로드를 정리하고 파트 URL을 발급하지 않는다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part",
      requiredHeaders: {},
    }));
    const abortMultipartUpload = fn(async () => undefined);
    const stateStore = await createActiveMultipartStateStore({
      expiresAt: Date.now() - 1,
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        issueMultipartUploadPartUrl,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(400);
    expect(abortMultipartUpload).toHaveBeenCalledWith({
      uploadId: "upload-id-1",
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
    });
    expect(
      await stateStore.get(
        "upload-id-1",
        `activities/${IDs.manager}/detail/multipart-key`,
      ),
    ).toBeNull();
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("만료된 멀티파트 원격 중단이 실패하면 로컬 상태를 보존한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part",
      requiredHeaders: {},
    }));
    const abortMultipartUpload = fn(async () => {
      throw new Error("temporary R2 failure");
    });
    const stateStore = await createActiveMultipartStateStore({
      expiresAt: Date.now() - 1,
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        issueMultipartUploadPartUrl,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(400);
    expect(
      await stateStore.get(
        "upload-id-1",
        `activities/${IDs.manager}/detail/multipart-key`,
      ),
    ).not.toBeNull();
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("만료된 멀티파트가 R2에 이미 없으면 로컬 상태를 제거한다", async () => {
    const issueMultipartUploadPartUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/multipart/part",
      requiredHeaders: {},
    }));
    const abortMultipartUpload = fn(async () => {
      throw Object.assign(new Error("upload no longer exists"), {
        name: "NoSuchUpload",
        $fault: "client",
        $metadata: { httpStatusCode: 404 },
      });
    });
    const stateStore = await createActiveMultipartStateStore({
      expiresAt: Date.now() - 1,
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        issueMultipartUploadPartUrl,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });

    expect(response.status).toBe(400);
    expect(
      await stateStore.get(
        "upload-id-1",
        `activities/${IDs.manager}/detail/multipart-key`,
      ),
    ).toBeNull();
    expect(issueMultipartUploadPartUrl).not.toHaveBeenCalled();
  });

  it("사용자별 활성 멀티파트 상한을 사전 확인해 원격 업로드를 만들지 않고 409를 반환한다", async () => {
    const stateStore = createMemoryMultipartUploadStateStore();
    for (let index = 0; index < 10; index += 1) {
      await stateStore.reserve({
        uploadId: `active-upload-${index}`,
        objectKey: `activities/${IDs.manager}/detail/active-key-${index}`,
        actorId: IDs.manager,
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        maxPartNumber: 1,
        expiresAt: Date.now() + 60_000,
      });
    }

    const initiateMultipartUpload = fn(async () => ({
      uploadId: "rejected-upload",
      objectKey: `activities/${IDs.manager}/detail/rejected-key`,
      publicUrl: "https://cdn.example.com/rejected-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 1,
    }));
    const abortMultipartUpload = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        initiateMultipartUpload,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "new.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        }),
      },
    );

    expect(response.status).toBe(409);
    await expectErrorCode(response, "CONFLICT");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
    expect(abortMultipartUpload).not.toHaveBeenCalled();
  });

  it("용량 사전 확인 뒤 예약 경합에서 상한에 도달하면 새 원격 업로드를 보상 중단한다", async () => {
    const backingStore = createMemoryMultipartUploadStateStore();
    const stateStore: MultipartUploadStateStore = {
      ...backingStore,
      assertActorCapacity: fn(async () => undefined),
      reserve: fn(async () => {
        throw new MultipartUploadLimitError();
      }),
    };
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "raced-upload",
      objectKey: `activities/${IDs.manager}/detail/raced-key`,
      publicUrl: "https://cdn.example.com/raced-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 1,
    }));
    const abortMultipartUpload = fn(async () => undefined);
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        initiateMultipartUpload,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "raced.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        }),
      },
    );

    expect(response.status).toBe(409);
    expect(initiateMultipartUpload).toHaveBeenCalledOnce();
    expect(abortMultipartUpload).toHaveBeenCalledWith({
      uploadId: "raced-upload",
      objectKey: `activities/${IDs.manager}/detail/raced-key`,
    });
  });

  it("초기화 시 해당 사용자의 만료 업로드만 제한된 수만큼 원격 정리하고 성공 건만 제거한다", async () => {
    const stateStore = createMemoryMultipartUploadStateStore();
    const expiredAt = Date.now() - 60_000;
    for (
      let index = 0;
      index < MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT + 1;
      index += 1
    ) {
      await stateStore.reserve({
        uploadId: `expired-upload-${index}`,
        objectKey: `activities/${IDs.manager}/detail/expired-key-${index}`,
        actorId: IDs.manager,
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        maxPartNumber: 1,
        expiresAt: expiredAt + index,
      });
    }
    await stateStore.reserve({
      uploadId: "other-actor-expired-upload",
      objectKey: `activities/${IDs.member}/detail/other-expired-key`,
      actorId: IDs.member,
      contentType: "image/png",
      fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 1,
      expiresAt: expiredAt - 1,
    });

    const initiateMultipartUpload = fn(async () => ({
      uploadId: "new-upload",
      objectKey: `activities/${IDs.manager}/detail/new-key`,
      publicUrl: "https://cdn.example.com/new-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 1,
    }));
    const abortMultipartUpload = fn(async (input: { uploadId: string }) => {
      if (input.uploadId === "expired-upload-0") {
        throw new Error("temporary R2 failure");
      }
    });
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({
        initiateMultipartUpload,
        abortMultipartUpload,
      }),
      multipartUploadStateStore: stateStore,
    });

    const response = await app.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "new.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes,
        }),
      },
    );

    expect(response.status).toBe(201);
    expect(abortMultipartUpload).toHaveBeenCalledTimes(
      MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT,
    );
    expect(
      await stateStore.get(
        "expired-upload-0",
        `activities/${IDs.manager}/detail/expired-key-0`,
      ),
    ).not.toBeNull();
    expect(
      await stateStore.get(
        "expired-upload-1",
        `activities/${IDs.manager}/detail/expired-key-1`,
      ),
    ).toBeNull();
    expect(
      await stateStore.get(
        `expired-upload-${MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT}`,
        `activities/${IDs.manager}/detail/expired-key-${MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT}`,
      ),
    ).not.toBeNull();
    expect(
      await stateStore.get(
        "other-actor-expired-upload",
        `activities/${IDs.member}/detail/other-expired-key`,
      ),
    ).not.toBeNull();
  });

  it("multipart part/complete/abort는 인증되지 않은 요청에 401을 반환한다", async () => {
    const app = createTestApp({ actor: null });

    const partResponse = await app.request("/api/uploads/multipart/part", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        partNumber: 1,
      }),
    });
    expect(partResponse.status).toBe(401);
    await expectErrorCode(partResponse, "UNAUTHORIZED");

    const completeResponse = await app.request("/api/uploads/multipart/complete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
        parts: [{ partNumber: 1, etag: '"etag-1"' }],
      }),
    });
    expect(completeResponse.status).toBe(401);
    await expectErrorCode(completeResponse, "UNAUTHORIZED");

    const abortResponse = await app.request("/api/uploads/multipart/abort", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        uploadId: "upload-id-1",
        objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      }),
    });
    expect(abortResponse.status).toBe(401);
    await expectErrorCode(abortResponse, "UNAUTHORIZED");
  });

  it("리소스 멀티파트 init 경로는 인증/권한/스토리지 설정 누락 분기를 처리한다", async () => {
    const unauthorizedApp = createTestApp({ actor: null });
    const unauthorizedResponse = await unauthorizedApp.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "large.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        }),
      },
    );
    expect(unauthorizedResponse.status).toBe(401);
    await expectErrorCode(unauthorizedResponse, "UNAUTHORIZED");

    const forbiddenInitiate = fn(async () => ({
      uploadId: "should-not-be-called",
      objectKey: `exhibitions/${IDs.member}/detail/mock`,
      publicUrl: "https://cdn.example.com/mock",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 2,
    }));
    const forbiddenApp = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload: forbiddenInitiate }),
    });
    const forbiddenResponse = await forbiddenApp.request(
      "/api/exhibitions/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "detail.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        }),
      },
    );
    expect(forbiddenResponse.status).toBe(403);
    await expectErrorCode(forbiddenResponse, "FORBIDDEN");
    expect(forbiddenInitiate).not.toHaveBeenCalled();

    const missingStorage = fn(async () => {
      throw new MissingStorageConfigError(["R2_BUCKET_NAME"]);
    });
    const missingStorageApp = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ initiateMultipartUpload: missingStorage }),
    });
    const missingStorageResponse = await missingStorageApp.request(
      "/api/activities/multipart/detail/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "large.png",
          contentType: "image/png",
          fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
        }),
      },
    );
    expect(missingStorageResponse.status).toBe(500);
    const missingStorageBody = await readJson<{ error: { message: string } }>(
      missingStorageResponse,
    );
    expect(missingStorageBody.error.message).toContain("R2_*");
  });

  it("/api/activities/multipart/detail/init은 regular_member에게 403을 반환한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "activity-upload-id",
      objectKey: `activities/${IDs.member}/detail/activity-image-key`,
      publicUrl: "https://cdn.example.com/activities/activity-image-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 4,
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/activities/multipart/detail/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "detail.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("/api/users/multipart/profile/init은 member 계열 사용자에게 허용된다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "profile-upload-id",
      objectKey: `users/${IDs.member}/profile/profile-key`,
      publicUrl: "https://cdn.example.com/users/profile-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 5,
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(201);
    expect(initiateMultipartUpload).toHaveBeenCalledWith({
      actorId: IDs.member,
      resource: "users",
      slot: "profile",
      fileName: "profile-large.png",
      contentType: "image/png",
      fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
    });
  });

  it("/api/users/multipart/profile/init은 미인증(unverified) 사용자에게 403을 반환한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "profile-upload-id",
      objectKey: `users/${IDs.manager}/profile/profile-key`,
      publicUrl: "https://cdn.example.com/users/profile-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 5,
    }));
    const app = createTestApp({
      actor: createActor("unverified", IDs.manager),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("/api/users/multipart/profile/init은 인증되지 않은 요청에 401을 반환한다", async () => {
    const app = createTestApp({ actor: null });
    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(401);
    await expectErrorCode(response, "UNAUTHORIZED");
  });

  it("/api/users/multipart/profile/init은 최대 파트 수 초과 시 413을 반환한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "profile-upload-id",
      objectKey: `users/${IDs.member}/profile/profile-key`,
      publicUrl: "https://cdn.example.com/users/profile-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 5,
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-huge.png",
        contentType: "image/png",
        fileSize:
          UPLOAD_LIMITS.multipartPartSizeBytes *
            (UPLOAD_LIMITS.multipartMaxParts + 1) +
          1,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("/api/users/multipart/profile/init은 스토리지 설정 누락 시 500을 반환한다", async () => {
    const initiateMultipartUpload = fn(async () => {
      throw new MissingStorageConfigError(["R2_BUCKET_NAME"]);
    });
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(500);
    const body = await readJson<{ error: { message: string } }>(response);
    expect(body.error.message).toContain("R2_*");
  });

  it("/api/activities/multipart/detail/init은 버킷 10GB 한도 초과가 예상되면 413으로 업로드를 차단한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "upload-id-1",
      objectKey: `activities/${IDs.manager}/detail/multipart-key`,
      publicUrl: "https://cdn.example.com/multipart-key",
      partSize: 8 * 1024 * 1024,
      maxPartNumber: 2,
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
      readR2TotalUsageBytes: () => R2_STORAGE_LIMIT_BYTES - 1,
    });

    const response = await app.request("/api/activities/multipart/detail/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "large.png",
        contentType: "image/png",
        fileSize: 2,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("/api/users/multipart/profile/init은 버킷 10GB 한도 초과가 예상되면 413으로 업로드를 차단한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "profile-upload-id",
      objectKey: `users/${IDs.member}/profile/profile-key`,
      publicUrl: "https://cdn.example.com/users/profile-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 5,
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
      readR2TotalUsageBytes: () => R2_STORAGE_LIMIT_BYTES - 4,
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: 8,
      }),
    });

    expect(response.status).toBe(413);
    await expectErrorCode(response, "BAD_REQUEST");
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("/api/users/multipart/profile/init 서비스 예외 시 500을 반환한다", async () => {
    const initiateMultipartUpload = fn(async () => {
      throw new Error("init failed");
    });
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request("/api/users/multipart/profile/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "profile-large.png",
        contentType: "image/png",
        fileSize: UPLOAD_LIMITS.multipartPartSizeBytes * 2,
      }),
    });

    expect(response.status).toBe(500);
    await expectErrorCode(response, "INTERNAL_ERROR");
  });
});

describe("attachment file presign routes", () => {
  const pdfPayload = {
    fileName: "2026-06-회계내역.pdf",
    contentType: "application/pdf",
    fileSize: 1024 * 1024,
  };

  it("/api/site/presign/file는 manager에게 403을 반환한다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "object-key",
      publicUrl: "https://cdn.example.com/object-key",
      requiredHeaders: { "Content-Type": "application/pdf" },
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/site/presign/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pdfPayload),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
    expect(issuePresignedPutUrl).not.toHaveBeenCalled();
  });

  it("/api/site/presign/file는 부회장에게 site/file 슬롯 presign을 발급한다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "object-key",
      publicUrl: "https://cdn.example.com/object-key",
      requiredHeaders: { "Content-Type": "application/pdf" },
    }));
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/site/presign/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pdfPayload),
    });

    expect(response.status).toBe(201);
    expect(issuePresignedPutUrl).toHaveBeenCalledWith({
      actorId: IDs.vicePresident,
      resource: "site",
      slot: "file",
      fileName: pdfPayload.fileName,
      contentType: "application/pdf",
      fileSize: pdfPayload.fileSize,
      fileId: expect.any(String),
    });
  });

  it("/api/activities/presign/file는 manager에게 activities/file 슬롯 presign을 발급한다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "object-key",
      publicUrl: "https://cdn.example.com/object-key",
      requiredHeaders: { "Content-Type": "application/pdf" },
    }));
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await app.request("/api/activities/presign/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pdfPayload),
    });

    expect(response.status).toBe(201);
    expect(issuePresignedPutUrl).toHaveBeenCalledWith({
      actorId: IDs.manager,
      resource: "activities",
      slot: "file",
      fileName: pdfPayload.fileName,
      contentType: "application/pdf",
      fileSize: pdfPayload.fileSize,
      fileId: expect.any(String),
    });
  });

  it("/api/activities/presign/file는 일반 멤버에게 403을 반환한다", async () => {
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock(),
    });

    const response = await app.request("/api/activities/presign/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pdfPayload),
    });

    expect(response.status).toBe(403);
    await expectErrorCode(response, "FORBIDDEN");
  });

  it("file presign 경로는 이미지 content-type을 415로 거부한다", async () => {
    const app = createTestApp({
      actor: createActor("vice_president", IDs.vicePresident),
      presignService: createPresignServiceMock(),
    });

    const response = await app.request("/api/site/presign/file", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "cover.png",
        contentType: "image/png",
        fileSize: 1024,
      }),
    });

    expect(response.status).toBe(415);
  });

  it("이미지 presign 경로는 문서 content-type을 415로 거부한다", async () => {
    const app = createTestApp({
      actor: createActor("manager", IDs.manager),
      presignService: createPresignServiceMock(),
    });

    const response = await app.request("/api/activities/presign/cover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(pdfPayload),
    });

    expect(response.status).toBe(415);
  });
});

describe("profile upload rate limit", () => {
  const profilePresignService = () =>
    createPresignServiceMock({
      issuePresignedPutUrl: fn(async () => ({
        uploadUrl: "https://upload.example.com/signed",
        objectKey: "users/profile-key",
        publicUrl: "https://cdn.example.com/users/profile-key",
        requiredHeaders: { "Content-Type": "image/png" },
      })),
    });

  const requestProfilePresign = (
    app: ReturnType<typeof createTestApp>,
    env: Record<string, unknown>,
  ) =>
    app.request(
      "/api/users/presign/profile",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "profile.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      },
      env,
    );

  it("회원별 한도를 넘으면 URL을 발급하지 않고 429를 돌려준다", async () => {
    const issuePresignedPutUrl = fn(async () => ({
      uploadUrl: "https://upload.example.com/signed",
      objectKey: "users/profile-key",
      publicUrl: "https://cdn.example.com/users/profile-key",
      requiredHeaders: { "Content-Type": "image/png" },
    }));
    const limit = fn(async () => ({ success: false }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ issuePresignedPutUrl }),
    });

    const response = await requestProfilePresign(app, {
      PROFILE_UPLOAD_RATE_LIMITER: { limit } as unknown as RateLimit,
    });

    expect(response.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({
      key: `profile-upload:${IDs.member}`,
    });
    expect(issuePresignedPutUrl).not.toHaveBeenCalled();
  });

  it("멀티파트 초기화에도 같은 한도를 적용한다", async () => {
    const initiateMultipartUpload = fn(async () => ({
      uploadId: "upload-id",
      objectKey: "users/profile-key",
      publicUrl: "https://cdn.example.com/users/profile-key",
      partSize: UPLOAD_LIMITS.multipartPartSizeBytes,
      maxPartNumber: 1,
    }));
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: createPresignServiceMock({ initiateMultipartUpload }),
    });

    const response = await app.request(
      "/api/users/multipart/profile/init",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fileName: "profile.png",
          contentType: "image/png",
          fileSize: 1024,
        }),
      },
      {
        PROFILE_UPLOAD_RATE_LIMITER: {
          limit: async () => ({ success: false }),
        } as unknown as RateLimit,
      },
    );

    expect(response.status).toBe(429);
    expect(initiateMultipartUpload).not.toHaveBeenCalled();
  });

  it("한도 안이거나, 바인딩이 없거나, 한도 조회가 실패하면 발급한다", async () => {
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      presignService: profilePresignService(),
    });

    const allowed = await requestProfilePresign(app, {
      PROFILE_UPLOAD_RATE_LIMITER: {
        limit: async () => ({ success: true }),
      } as unknown as RateLimit,
    });
    const unbound = await requestProfilePresign(app, {});
    const failing = await requestProfilePresign(app, {
      PROFILE_UPLOAD_RATE_LIMITER: {
        limit: async () => {
          throw new Error("limiter unavailable");
        },
      } as unknown as RateLimit,
    });

    expect(allowed.status).toBe(201);
    expect(unbound.status).toBe(201);
    expect(failing.status).toBe(201);
  });

  describe("회원별 프로필 저장 한도", () => {
    const requestProfileUpload = (
      path: string,
      usage: { bytes: number; objectCount: number; complete: boolean },
      role: "regular_member" | "manager" | "president" = "regular_member",
    ) => {
      const readUploadedUsage = fn(async () => usage);
      const app = createTestApp({
        actor: createActor(role, IDs.member),
        presignService: profilePresignService(),
        overrides: { readUploadedUsage },
      });
      return {
        readUploadedUsage,
        response: app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fileName: "profile.png",
            contentType: "image/png",
            fileSize: 1024,
          }),
        }),
      };
    };
    const small = { bytes: 1024, objectCount: 1, complete: true };

    it.each([
      ["/api/users/presign/profile"],
      ["/api/users/multipart/profile/init"],
    ])("올려 둔 파일이 1GiB 이상이면 %s가 413을 돌려준다", async (path) => {
      const { readUploadedUsage, response } = requestProfileUpload(path, {
        ...small,
        bytes: 1024 * 1024 * 1024,
      });

      expect((await response).status).toBe(413);
      expect(readUploadedUsage).toHaveBeenCalledWith(
        expect.anything(),
        `users/${IDs.member}/profile/`,
      );
    });

    it("작은 파일을 너무 많이 올려 둬도 413을 돌려준다", async () => {
      const path = "/api/users/presign/profile";

      expect(
        (await requestProfileUpload(path, { ...small, objectCount: 500 }).response)
          .status,
      ).toBe(413);
      expect(
        (await requestProfileUpload(path, { ...small, complete: false }).response)
          .status,
      ).toBe(413);
      expect((await requestProfileUpload(path, small).response).status).toBe(201);
    });

    // 부장 이상은 다른 회원의 사진도 자기 이름 아래에 올린다(회원 정보 수정 화면).
    it.each(["president", "manager"] as const)(
      "다른 회원의 사진을 대신 올리는 %s에게는 적용하지 않는다",
      async (role) => {
        const { response } = requestProfileUpload(
          "/api/users/presign/profile",
          { ...small, bytes: 5 * 1024 * 1024 * 1024 },
          role,
        );

        expect((await response).status).toBe(201);
      },
    );
  });
});
