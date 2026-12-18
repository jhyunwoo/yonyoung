import "server-only";

import type { NextRequest } from "next/server";
import { getProxyClientIpSecret } from "@/server/env";

/**
 * 방문자 IP를 API에 전달한다(조회수·클라이언트 등록 rate limit 키). API는 공유 비밀이 일치할 때만 이 값을
 * 믿는다 — 비밀이 없으면 아무것도 보내지 않는다. 들어온 요청의 같은 이름 헤더는
 * `buildUpstreamProxyHeaders`의 allowlist에 없어 그대로 전달되지 않는다.
 */
export const buildClientIpHeaders = (request: NextRequest): Record<string, string> => {
  const secret = getProxyClientIpSecret();
  // `x-real-ip`를 먼저 본다. 운영에서는 앞단(Traefik)이 덮어써 방문자가 정할 수 없다(수집 라우트와 같은 기준).
  // `x-forwarded-for`의 맨 왼쪽 값은 방문자가 보낸 헤더가 그대로 남을 수 있어, `x-real-ip`가 없을 때(로컬 실행)만 쓴다.
  const clientIp =
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (!secret || !clientIp) {
    return {};
  }

  return {
    "x-yonyoung-client-ip": clientIp,
    "x-yonyoung-proxy-auth": secret,
  };
};
