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
