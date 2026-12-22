import "server-only";

import { env } from "cloudflare:workers";

/** 웹 Worker가 쓰는 Cloudflare 바인딩. 이름은 cloudflare.config.ts 의 env 와 같다. */
export type WebWorkerEnv = {
  /** 운영 API Worker(yonyoung-api) 서비스 바인딩. 운영 배포에만 있다. */
  API?: { fetch(request: Request): Promise<Response> };
};

export const getWorkerEnv = (): WebWorkerEnv => env as WebWorkerEnv;
