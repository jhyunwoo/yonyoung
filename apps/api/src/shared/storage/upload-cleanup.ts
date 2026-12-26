import { AppError } from "../errors/AppError";
import { extractIssuedObjectKeys } from "./object-keys";

/**
 * 지워질 파일을 알아내기 위한 변경 전 조회. 정리는 부가 작업이므로 이 조회가 실패해도
 * 본 요청(삭제·수정)은 그대로 진행한다 — 그때 놓친 파일은 고아 정리가 지운다.
 */
export const readBeforeUploadCleanup = async <T>(
  read: () => Promise<T | null>,
): Promise<T | null> => {
  try {
    return await read();
  } catch {
    return null;
  }
};

const readIssuedKeys = (values: readonly unknown[]): string[] =>
  values
    .flat()
    .flatMap((value) =>
      typeof value === "string" ? extractIssuedObjectKeys(value) : [],
    );

/**
 * 남이 올린 파일의 주소를 새로 적는 쓰기를 거절한다. 살아 있는 행에 적힌 키는 쓰는 중인 파일로
 * 세므로, 남의 키를 적어 두면 주인이나 회장단이 지운 파일이 R2에 남아 계속 공개된다.
 * 이미 그 자리에 있던 키(`readCurrent`)는 허용한다 — 다른 운영진이 올린 사진을 그대로 두고
 * 고치는 경우다. 다른 자리에 있던 키까지 돌려주면 베껴 둔 주소가 지운 파일을 남긴다.
 */
export const assertNoForeignUploadKeys = async (
  actorId: string,
  next: readonly unknown[],
  readCurrent: () => Promise<readonly unknown[]> = async () => [],
): Promise<void> => {
  const foreignKeys = readIssuedKeys(next).filter(
    (key) => key.split("/")[1] !== actorId,
  );
  if (foreignKeys.length === 0) {
    return;
  }

  const current = new Set(readIssuedKeys(await readCurrent()));
  if (foreignKeys.some((key) => !current.has(key))) {
    throw AppError.badRequest(
      "다른 사람이 올린 파일의 주소는 넣을 수 없습니다. 파일을 직접 올려 주세요.",
    );
  }
};
