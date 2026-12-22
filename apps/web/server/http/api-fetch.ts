import "server-only";

import { getApiBaseUrl } from "@/server/env";
import { getWorkerEnv } from "@/server/platform/worker-env";

const originOf = (value: string | URL): string | null => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

/**
 * 웹 서버에서 API를 부를 때 쓰는 fetch.
 * 운영에서는 API 주소(API_BASE_URL) 요청을 서비스 바인딩 `API`로 보내 인터넷을 거치지 않고
 * 같은 Cloudflare 안에서 API Worker를 바로 부른다. 바인딩이 없거나(로컬 dev·e2e) API가 아닌
 * 주소는 전역 fetch로 보낸다.
 */
export const apiFetch = (input: string | URL, init?: RequestInit): Promise<Response> => {
  const binding = getWorkerEnv().API;
  if (binding && originOf(input) === originOf(getApiBaseUrl())) {
    return binding.fetch(new Request(input, init));
  }

  return fetch(input, init);
};
