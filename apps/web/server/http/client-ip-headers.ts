import "server-only";

import type { NextRequest } from "next/server";
import { getProxyClientIpSecret } from "@/server/env";

/**
 * 요청 헤더에서 방문자 IP를 읽는다. 웹에서 방문자 IP가 필요한 곳은 모두 이 함수를 쓴다.
 * `cf-connecting-ip`는 읽지 않는다. 웹 앞단(Traefik)은 `x-real-ip`·`x-forwarded-for`만 덮어쓰므로
 * 그 헤더는 방문자가 마음대로 보낼 수 있다.
 */
export const readClientIp = (headers: Pick<Headers, "get">): string | undefined =>
  // `x-real-ip`를 먼저 본다. 운영에서는 앞단(Traefik)이 덮어써 방문자가 정할 수 없다(수집 라우트와 같은 기준).
  // `x-forwarded-for`의 맨 왼쪽 값은 방문자가 보낸 헤더가 그대로 남을 수 있어, `x-real-ip`가 없을 때(로컬 실행)만 쓴다.
  headers.get("x-real-ip")?.trim() ||
  headers.get("x-forwarded-for")?.split(",")[0]?.trim();

/**
 * 방문자 IP를 API에 전달한다(조회수·클라이언트 등록 rate limit 키). API는 공유 비밀이 일치할 때만 이 값을
 * 믿는다 — 비밀이 없으면 아무것도 보내지 않는다. 들어온 요청의 같은 이름 헤더는
 * `buildUpstreamProxyHeaders`의 allowlist에 없어 그대로 전달되지 않는다.
 */
export const buildClientIpHeaders = (request: NextRequest): Record<string, string> => {
  const secret = getProxyClientIpSecret();
  const clientIp = readClientIp(request.headers);
  if (!secret || !clientIp) {
    return {};
  }

  return {
    "x-yonyoung-client-ip": clientIp,
    "x-yonyoung-proxy-auth": secret,
  };
};
