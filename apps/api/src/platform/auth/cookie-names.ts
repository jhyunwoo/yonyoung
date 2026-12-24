const NON_PRINTABLE_COOKIE_NAME_PATTERN = /^[^=]*[^\t\x20-\x7E]/;

/**
 * 이름에 탭·공백과 인쇄 가능한 ASCII 밖의 문자가 있는 쿠키를 뺀다. Better Auth에 요청 헤더를
 * 넘기기 전에 거친다.
 *
 * Better Auth는 쿠키 이름을 trim()하므로 앞에 U+00A0·U+2000·VT·FF 같은 문자가 붙은 이름도 `__Host-`
 * 세션 쿠키로 읽는다. 브라우저는 그 이름을 `__Host-`로 보지 않아, 같은 yonsei.ac.kr 아래의 다른 사이트가
 * Domain을 붙여 심는 것을 막지 못할 수 있다.
 */
export const dropNonPrintableCookieNames = (headers: Headers): Headers => {
  const pairs = headers.get("cookie")?.split(";") ?? [];
  const kept = pairs.filter(
    (pair) => !NON_PRINTABLE_COOKIE_NAME_PATTERN.test(pair),
  );
  if (kept.length === pairs.length) {
    return headers;
  }

  const next = new Headers(headers);
  next.set("cookie", kept.join(";"));
  return next;
};
