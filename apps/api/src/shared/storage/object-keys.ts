import { ALLOWED_ATTACHMENT_CONTENT_TYPES } from "@yonyoung/contracts/attachments";
import { ALLOWED_IMAGE_CONTENT_TYPES } from "@yonyoung/contracts/uploads";

export { ALLOWED_ATTACHMENT_CONTENT_TYPES, ALLOWED_IMAGE_CONTENT_TYPES };

export const UPLOAD_LIMITS = {
  maxSinglePartBytes: 1024 * 1024 * 1024,
  maxMultipartBytes: 1024 * 1024 * 1024,
  // 프로필·대표 사진은 임원이 아닌 일반 회원도 올린다. 1GiB를 그대로 허용하면 회원 한 명이
  // 10번의 업로드로 공용 버킷(10GiB)을 채워 모든 업로드를 막을 수 있다.
  maxProfileImageBytes: 50 * 1024 * 1024,
  // 회원 한 명이 users/ 아래에 둘 수 있는 총량과 개수. 프로필 1장과 대표 사진 10장을 모두 최대
  // 크기로 올려도 550MiB라 정상 사용은 닿지 않는다. 진행 중인 예약(회원별 최대 1GiB)은 따로 센다.
  maxProfileStorageBytesPerActor: 1024 * 1024 * 1024,
  maxProfileObjectsPerActor: 500,
  multipartPartSizeBytes: 8 * 1024 * 1024,
  multipartMaxParts: 10_000,
} as const;

export const MANAGED_UPLOAD_RESOURCE_PATHS = [
  "activities",
  "exhibitions",
  "users",
  // notices 경로는 모집(recruiting) 이미지와 레거시 공지 이미지 objectKey가 사용한다
  "notices",
  "site",
  // 졸업스냅 페이지의 포스터·대표 사진·포트폴리오 사진
  "graduation-snap",
] as const;

export const MANAGED_UPLOAD_SLOTS = [
  "cover",
  "detail",
  "profile",
  "image",
  "file",
] as const;

export type ManagedUploadResourcePath =
  (typeof MANAGED_UPLOAD_RESOURCE_PATHS)[number];
export type ManagedUploadSlot = (typeof MANAGED_UPLOAD_SLOTS)[number];

export const PRESIGNED_URL_EXPIRES_IN_SECONDS = 3600;

const SAFE_OBJECT_SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,160}$/;
const SAFE_ACTOR_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;
const SLOT_ALLOWLIST_BY_PATH: Record<
  ManagedUploadResourcePath,
  readonly ManagedUploadSlot[]
> = {
  activities: ["cover", "detail", "file"],
  exhibitions: ["cover", "detail"],
  users: ["profile"],
  notices: ["image"],
  site: ["file"],
  "graduation-snap": ["image"],
};

const isManagedResourcePath = (
  value: string,
): value is ManagedUploadResourcePath => {
  return (MANAGED_UPLOAD_RESOURCE_PATHS as readonly string[]).includes(value);
};

const isManagedUploadSlot = (value: string): value is ManagedUploadSlot => {
  return (MANAGED_UPLOAD_SLOTS as readonly string[]).includes(value);
};

export const parseManagedObjectKey = (
  objectKey: string,
): {
  resourcePath: ManagedUploadResourcePath;
  actorId: string;
  slot: ManagedUploadSlot;
  fileToken: string;
} | null => {
  const segments = objectKey.split("/");
  if (segments.length !== 4) {
    return null;
  }

  const [resourcePath, actorId, slot, fileToken] = segments;
  if (
    !resourcePath ||
    !actorId ||
    !slot ||
    !fileToken ||
    !isManagedResourcePath(resourcePath) ||
    !isManagedUploadSlot(slot)
  ) {
    return null;
  }

  if (!SLOT_ALLOWLIST_BY_PATH[resourcePath].includes(slot)) {
    return null;
  }

  if (
    !SAFE_ACTOR_ID_PATTERN.test(actorId) ||
    !SAFE_OBJECT_SEGMENT_PATTERN.test(fileToken)
  ) {
    return null;
  }

  return {
    resourcePath,
    actorId,
    slot,
    fileToken,
  };
};

/**
 * fileId로 발급한 객체 키에서 파일명을 뺀 앞부분. 단일 업로드 용량 예약의 ID로 써서,
 * 정산 때 예약 행만으로 그 예약이 내준 객체를 찾을 수 있게 한다.
 */
export const buildUploadObjectKeyPrefix = (input: {
  actorId: string;
  resource: ManagedUploadResourcePath;
  slot: ManagedUploadSlot;
  fileId: string;
}): string =>
  `${input.resource}/${input.actorId}/${input.slot}/${input.fileId}`;

/** 예약 ID가 그 사용자의 관리 객체 키 앞부분 형식인지 확인한다. */
export const isUploadObjectKeyPrefixOwnedBy = (
  keyPrefix: string,
  actorId: string,
): boolean => parseManagedObjectKey(`${keyPrefix}-x`)?.actorId === actorId;

const MANAGED_KEY_PATTERN = new RegExp(
  `(?:${MANAGED_UPLOAD_RESOURCE_PATHS.join("|")})/[A-Za-z0-9_-]{1,120}/[a-z]+/[A-Za-z0-9._-]{1,160}`,
  "g",
);

export const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** 문자열 안의 관리 형식 객체 키를 모두 찾는다(URL 인코딩된 형태 포함). */
export const extractManagedObjectKeys = (value: unknown): string[] => {
  if (typeof value !== "string" || value.length === 0) {
    return [];
  }

  const keys = new Set<string>();
  for (const candidate of [value, safeDecode(value)]) {
    for (const match of candidate.matchAll(MANAGED_KEY_PATTERN)) {
      keys.add(match[0]);
    }
  }
  return [...keys];
};

// 파일명은 발급할 때 `<UUID>-`로 시작하게 한다. 옛 업로드는 `<밀리초 시각>-`이다.
const ISSUED_KEY_PATTERN = new RegExp(
  `(?=((?:${MANAGED_UPLOAD_RESOURCE_PATHS.join("|")})/[A-Za-z0-9_-]{1,120}/[a-z]+/(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|\\d{13})-[A-Za-z0-9._-]{0,123}))`,
  "g",
);

/**
 * 문자열 안의, 실제로 발급된 형식의 객체 키. 경로 모양만 비슷한 남의 사이트 주소
 * (`/exhibitions/2026/detail/spring`)는 세지 않고, 다른 키 안에 겹쳐 쓴 키도 찾는다
 * (삭제 전 참조 확인이 부분 문자열로 찾으므로 겹친 키도 참조가 된다).
 */
export const extractIssuedObjectKeys = (value: string): string[] =>
  [value, safeDecode(value)].flatMap((candidate) =>
    [...candidate.matchAll(ISSUED_KEY_PATTERN)].map((match) => match[1] ?? ""),
  );

const collectKeys = (values: readonly unknown[]): Set<string> => {
  const keys = new Set<string>();
  for (const value of values.flat()) {
    for (const key of extractManagedObjectKeys(value)) {
      keys.add(key);
    }
  }
  return keys;
};

/** 변경 전 값에는 있고 변경 후 값에는 없는 관리 객체 키. */
export const collectRemovedObjectKeys = (
  before: readonly unknown[],
  after: readonly unknown[] = [],
): string[] => {
  const kept = collectKeys(after);
  return [...collectKeys(before)].filter((key) => !kept.has(key));
};
