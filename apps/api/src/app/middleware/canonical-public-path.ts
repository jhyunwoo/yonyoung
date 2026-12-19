import type { MiddlewareHandler } from "hono";
import type { HonoAppEnv } from "../../shared/env/bindings";
import { AppError } from "../../shared/errors/AppError";

// Hono는 퍼센트 인코딩을 푼 경로로 라우팅하지만 공개 캐시 키(엣지·KV·엔트리포인트)는 원래
// URL 경로를 쓴다. `/api/public/activit%69es`처럼 같은 라우트를 다른 철자로 부르면 매번 새 캐시
// 항목이 되어 요청마다 D1·R2를 읽게 된다. 공개 경로는 모두 ASCII라 정규형만 받는다.
// 공개 라우트는 여러 도메인 라우터에 나뉘어 있으므로 라우터 마운트 전에 앱 전체에 건다.
export const canonicalPublicPathMiddleware: MiddlewareHandler<
  HonoAppEnv
> = async (c, next) => {
  if (new URL(c.req.url).pathname !== c.req.path) {
    throw AppError.notFound();
  }
  await next();
};
