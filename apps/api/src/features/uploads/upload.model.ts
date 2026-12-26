export type PresignService = {
  issuePresignedPutUrl: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
    /** 객체 키의 무작위 부분. 생략하면 새로 만든다. */
    fileId?: string;
  }) => Promise<{
    uploadUrl: string;
    objectKey: string;
    publicUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  initiateMultipartUpload: (input: {
    actorId: string;
    resource:
      | "activities"
      | "exhibitions"
      | "users"
      | "notices"
      | "site"
      | "graduation-snap";
    slot: "cover" | "detail" | "profile" | "image" | "file";
    fileName: string;
    contentType: string;
    fileSize: number;
  }) => Promise<{
    uploadId: string;
    objectKey: string;
    publicUrl: string;
    partSize: number;
    maxPartNumber: number;
  }>;
  issueMultipartUploadPartUrl: (input: {
    uploadId: string;
    objectKey: string;
    partNumber: number;
    contentLength: number;
  }) => Promise<{
    uploadUrl: string;
    requiredHeaders: Record<string, string>;
  }>;
  completeMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
    parts: Array<{ partNumber: number; etag: string }>;
  }) => Promise<{
    objectKey: string;
    publicUrl: string;
  }>;
  abortMultipartUpload: (input: {
    uploadId: string;
    objectKey: string;
  }) => Promise<void>;
};

/** 업로드 한도 판정이 읽는 버킷 사용량 스캔 결과. platform의 `R2UsageScanResult`가 그대로 들어맞는다. */
export type UsageScanResult = {
  totalUsageBytes: number;
  /** 예산 초과나 커서 이상으로 중단되면 false. false면 합계는 하한값일 뿐이다. */
  complete: boolean;
  observedAt: number;
};

export const UPLOAD_RESERVATION_OBSERVATION_MAX_AGE_MS = 30 * 1000;
export const UPLOAD_RESERVATION_SETTLEMENT_GRACE_MS = 2 * 60 * 1000;
export const UPLOAD_RESERVATION_MAX_BYTES_PER_ACTOR = 1024 * 1024 * 1024;
/** 지운 파일의 용량을 업로드 URL이 만료될 때까지 잡아 두는 예약의 ID 앞부분. */
export const DELETED_UPLOAD_HOLD_ID_PREFIX = "deleted-upload:";

export class UploadReservationLimitError extends Error {
  constructor() {
    super("동시에 예약할 수 있는 업로드 수 또는 용량을 초과했습니다.");
    this.name = "UploadReservationLimitError";
  }
}

export class UploadStorageCapacityError extends Error {
  constructor() {
    super("예약된 업로드를 포함하면 버킷 저장공간 10GB 한도를 초과합니다.");
    this.name = "UploadStorageCapacityError";
  }
}

export type UploadReservation = {
  id: string;
  actorId: string;
  fileSize: number;
  observedUsedBytes: number;
  observedAt: number;
  grantExpiresAt: number;
  expiresAt: number;
};

export interface UploadReservationStore {
  assertActorCapacity(
    actorId: string,
    fileSize: number,
    now: number,
  ): Promise<void>;
  reserve(reservation: UploadReservation): Promise<void>;
  get(id: string): Promise<UploadReservation | null>;
  /** 그 회원의 용량을 아직 차지하고 있는 예약. */
  listActive(actorId: string, now: number): Promise<UploadReservation[]>;
  remove(id: string): Promise<void>;
  settle(id: string, expiresAt: number): Promise<void>;
  /**
   * 동시 예약 슬롯만 반납하고 용량은 발급한 URL이 만료될 때(+graceMs)까지 점유한다.
   * 슬롯을 이미 반납한 예약에는 아무것도 하지 않는다 — 반납 시 URL 만료 시각이 지워지므로
   * 다시 호출해 점유를 줄일 수 없어야 한다.
   */
  holdUntilGrantExpiry(id: string, now: number, graceMs: number): Promise<void>;
  /**
   * 업로드 예약을 지운 파일의 용량 예약으로 바꾼다. ID가 바뀌므로 뒤늦은 정산이 이 점유를
   * 줄이지 못한다. 예약이 이미 만료되었거나 없으면 false.
   */
  convertToDeletedUploadHold(
    id: string,
    now: number,
    expiresAt: number,
  ): Promise<boolean>;
}

export const MULTIPART_UPLOAD_STATE_TTL_MS = 2 * 60 * 60 * 1000;
export const MULTIPART_UPLOAD_EXPIRED_CLEANUP_LIMIT = 10;

export class MultipartUploadLimitError extends Error {
  constructor() {
    super("동시에 진행할 수 있는 멀티파트 업로드 수를 초과했습니다.");
    this.name = "MultipartUploadLimitError";
  }
}

export type MultipartUploadState = {
  uploadId: string;
  objectKey: string;
  reservationId?: string | null;
  actorId: string;
  contentType: string;
  fileSize: number;
  partSize: number;
  maxPartNumber: number;
  expiresAt: number;
};

export interface MultipartUploadStateStore {
  assertActorCapacity(actorId: string, now: number): Promise<void>;
  reserve(state: MultipartUploadState): Promise<void>;
  get(
    uploadId: string,
    objectKey: string,
  ): Promise<MultipartUploadState | null>;
  remove(uploadId: string, objectKey: string): Promise<void>;
  listExpiredByActor(
    actorId: string,
    now: number,
    limit: number,
  ): Promise<MultipartUploadState[]>;
}

/**
 * 업로드 유스케이스가 쓰는 인프라 포트. 저장소 getter는 원래 `dependencies.getX(c)`를 부르던
 * 자리에서만 불러, 요청 하나가 D1 세션을 여는 횟수와 순서를 그대로 지킨다.
 */
export type UploadPorts = {
  presign: () => PresignService;
  reservations: () => UploadReservationStore;
  multipartState: () => MultipartUploadStateStore;
  readTotalUsageBytes: () => Promise<UsageScanResult>;
  /** 캐시된 버킷 사용량을 버린다. */
  invalidateUsage: () => Promise<void>;
  /** 키가 keyPrefix로 시작하는 업로드 객체의 크기. 없으면 null. */
  findUploadedObjectSize: (keyPrefix: string) => Promise<number | null>;
  /** 원격 멀티파트 업로드가 이미 없다는 스토리지 에러인지 판정한다. */
  isNoSuchMultipartUploadError: (error: unknown) => boolean;
};

/** `scheduleRemovedUploadCleanup(c, deps, before, after)`를 주입하기 위한 포트. users·activities·exhibitions 서비스가 쓴다. */
export type ScheduleUploadCleanup = (
  before: readonly unknown[],
  after?: readonly unknown[],
) => Promise<void>;
