import type { MiddlewareHandler } from "hono";
import type { HonoAppEnv } from "../../shared/env/bindings";
import { resolveRequestId } from "../../shared/http/request-id";

export const requestIdMiddleware: MiddlewareHandler<HonoAppEnv> = async (
  c,
  next,
) => {
  const requestId = resolveRequestId(c.req.raw);

  c.set("requestId", requestId);
  c.set("correlationId", requestId);
  c.set("startedAt", performance.now());
  c.set("cacheStatus", null);
  c.set("actorResolved", false);
  c.set("dataService", null);

  await next();

  c.res.headers.set("X-Request-Id", requestId);
  c.res.headers.set("X-Correlation-Id", requestId);
};
