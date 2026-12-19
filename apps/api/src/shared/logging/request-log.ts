import { logger } from "./logger";

type WaitUntilContext = {
  waitUntil(promise: Promise<unknown>): void;
};

const resolveExecutionContext = (c: {
  executionCtx?: WaitUntilContext;
}): WaitUntilContext | undefined => {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
};

export const enqueueLog = (
  c: { executionCtx?: WaitUntilContext },
  run: () => void,
): void => {
  const task = Promise.resolve().then(run);
  const executionCtx = resolveExecutionContext(c);

  if (executionCtx && typeof executionCtx.waitUntil === "function") {
    executionCtx.waitUntil(task);
    return;
  }

  void task;
};

const readRequestId = (c: { get: (key: "requestId") => string }): string =>
  c.get("requestId");

export const logError = (
  c: {
    req: { method: string; path: string };
    get: (key: "requestId") => string;
    executionCtx?: WaitUntilContext;
  },
  error: unknown,
  context?: Record<string, unknown> & { event?: string },
) => {
  const message = error instanceof Error ? error.message : String(error);
  const { event, ...extra } = context ?? {};

  enqueueLog(c, () => {
    logger.error({
      event: event ?? "request.failed",
      requestId: readRequestId(c),
      method: c.req.method,
      route: c.req.path,
      message,
      ...extra,
    });
  });
};
