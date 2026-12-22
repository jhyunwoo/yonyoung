/** 요청이 정하는 값이 응답 헤더와 로그에 그대로 실리므로 추적에 필요한 문자와 길이만 받는다. */
const CORRELATION_ID_PATTERN = /^[\w.:-]{1,128}$/;

export const resolveCorrelationId = (value: string | null | undefined): string => {
  const candidate = value?.trim();
  return candidate && CORRELATION_ID_PATTERN.test(candidate)
    ? candidate
    : crypto.randomUUID();
};
