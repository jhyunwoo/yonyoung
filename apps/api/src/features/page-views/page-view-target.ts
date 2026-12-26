import type { PageViewDevice } from "./page-view.model";

// 실제 유입 호스트는 이보다 짧다. 익명 요청이 긴 값으로 D1을 채우지 못하게 저장할 길이를 묶는다.
const MAX_STORED_HOST_LENGTH = 100;
const HOSTNAME_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/**
 * 공개 엔드포인트라 클라이언트가 보낸 값을 그대로 믿지 않는다.
 * 호스트명 형식이 아니면 "other" 한 버킷으로 모아 행 수가 늘어나지 않게 한다.
 */
export const normalizeReferrerHost = (raw: string | undefined): string => {
  const trimmed = raw?.trim().toLowerCase();
  if (!trimmed) {
    return "direct";
  }

  const host = trimmed.replace(/^(www|m)\./, "");
  if (host.length > MAX_STORED_HOST_LENGTH || !HOSTNAME_PATTERN.test(host)) {
    return "other";
  }
  return host;
};

export const classifyDevice = (
  userAgent: string | undefined,
): PageViewDevice => {
  if (!userAgent) {
    return "desktop";
  }
  if (
    /iPad|Tablet/i.test(userAgent) ||
    /Android(?!.*Mobile)/i.test(userAgent)
  ) {
    return "tablet";
  }
  if (/Mobi|iPhone|Android/i.test(userAgent)) {
    return "mobile";
  }
  return "desktop";
};
