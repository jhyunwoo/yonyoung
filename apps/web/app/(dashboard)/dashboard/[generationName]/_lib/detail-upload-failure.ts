/**
 * 추가 폼이 세부 사진 업로드에 실패한 사유를 수정 폼에 넘긴다. 주소에 실으면 링크를 만든 사람이
 * 관리자 화면의 안내 문구를 지어낼 수 있어 메모리에만 둔다. 새로고침하면 사유는 사라진다.
 */
let lastFailure: { postId: string; reason: string } | null = null;

export const rememberDetailUploadFailure = (postId: string, reason: string): void => {
  lastFailure = { postId, reason };
};

export const withDetailUploadFailureReason = (
  notice: string | null,
  postId: string,
): string | null =>
  notice && lastFailure?.postId === postId
    ? `${notice} (사유: ${lastFailure.reason})`
    : notice;
