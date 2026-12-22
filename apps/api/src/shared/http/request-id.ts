/**
 * 요청 ID는 응답 헤더와 로그에 그대로 실린다. 클라이언트가 정하는 값이므로 추적에 필요한
 * 문자와 길이만 받고, 나머지는 버린다.
 */
const REQUEST_ID_PATTERN = /^[\w.:-]{1,128}$/;

const readHeader = (request: Request, name: string): string | null => {
  const value = request.headers.get(name)?.trim();
  return value && REQUEST_ID_PATTERN.test(value) ? value : null;
};

/** 들어온 `x-request-id`, 없으면 `cf-ray`, 둘 다 쓸 수 없으면 새 UUID. */
export const resolveRequestId = (request: Request): string =>
  readHeader(request, "x-request-id") ??
  readHeader(request, "cf-ray") ??
  crypto.randomUUID();
