import { OpenAPIHono, type OpenAPIHonoOptions } from "@hono/zod-openapi";
import type { HonoAppEnv } from "../shared/env/bindings";
import { AppError } from "../shared/errors/AppError";
import { notFound } from "../shared/http/response";
import {
  type AppDependencies,
  createDefaultDependencies,
} from "./dependencies";
import { withInternalActorResolution } from "../features/mcp/internal-actor";
import { mountDomainRouters } from "./routes";
import { errorHandler } from "./middleware/errorHandler";
import { loggerMiddleware } from "./middleware/logger";
import {
  createMaxBodySizeMiddleware,
  maxBodySizeMiddleware,
} from "./middleware/body-size";
import { apiCorsMiddleware } from "./middleware/cors";
import { apiCsrfProtectionMiddleware } from "./middleware/csrf";
import { requestIdMiddleware } from "./middleware/requestId";
import { responseTimingMiddleware } from "./middleware/response-timing";
import { apiSecurityHeadersMiddleware } from "./middleware/securityHeaders";
import { legacyApiRedirectMiddleware } from "./middleware/legacyApiRedirect";
import { sessionMiddleware } from "./middleware/session";
import { canonicalPublicPathMiddleware } from "./middleware/canonical-public-path";
import { registerSystemRoutes } from "./system/system.routes";

const AUTH_MAX_BODY_BYTES = 64 * 1024;
const OAUTH_REGISTER_MAX_BODY_BYTES = 16 * 1024;

const createValidationMessage = (result: {
  error: {
    issues: Array<{ message: string; path: unknown[]; code: string }>;
  };
}) => {
  return (
    result.error.issues
      .map((issue) => issue.message)
      .filter((text) => text.length > 0)
      .join(", ") || "요청 데이터가 올바르지 않습니다."
  );
};

// zod-openapi validation 실패를 애플리케이션 전역의 단일 에러 봉투로 흘려보낸다.
const defaultValidationHook: OpenAPIHonoOptions<HonoAppEnv>["defaultHook"] = (
  result,
) => {
  if (result.success) {
    return;
  }

  throw AppError.validation(createValidationMessage(result), {
    issues: result.error.issues,
  });
};

const registerSecuritySchemes = (app: OpenAPIHono<HonoAppEnv>) => {
  app.openAPIRegistry.registerComponent("securitySchemes", "cookieAuth", {
    type: "apiKey",
    in: "cookie",
    name: "better-auth.session_token",
  });
};

// 등록 순서가 곧 실행 순서다. Better Auth는 라우트 등록 전에 CORS가 잡혀 있어야 하고,
// 세션 해석은 body-size/CSRF 검사를 통과한 요청에만 수행한다.
const registerMiddleware = (
  app: OpenAPIHono<HonoAppEnv>,
  dependencies: AppDependencies,
) => {
  app.use("*", requestIdMiddleware);
  app.use("*", loggerMiddleware);
  app.use("*", responseTimingMiddleware);
  // /health, /mcp, /.well-known 처럼 /api 밖에 있는 응답과 본문 한도·CSRF 거절 응답에도 싣는다.
  app.use("*", apiSecurityHeadersMiddleware);

  app.use("/users", legacyApiRedirectMiddleware);
  app.use("/users/*", legacyApiRedirectMiddleware);

  // 익명 클라이언트 등록(DCR)이 받은 값을 그대로 D1에 쓴다. 인증 요청은 본문이 작으므로
  // 요청 하나가 수 MB짜리 행을 만들지 못하게 한도를 따로 둔다.
  app.use(
    "/api/auth/oauth2/register",
    createMaxBodySizeMiddleware(OAUTH_REGISTER_MAX_BODY_BYTES),
  );
  app.use("/api/auth/*", createMaxBodySizeMiddleware(AUTH_MAX_BODY_BYTES));
  app.use("/api/*", maxBodySizeMiddleware);
  app.use("/mcp", maxBodySizeMiddleware);

  // Better Auth requires CORS to be configured before route registration.
  app.use("/api/*", apiCorsMiddleware);
  app.options("/api/*", apiCorsMiddleware);

  app.use("/api/*", apiCsrfProtectionMiddleware);

  app.use("/api/*", sessionMiddleware(dependencies));

  // 공개 라우트는 여러 도메인 라우터에 나뉘어 있다. 어느 라우터가 먼저 매칭하든 정규형 검사를 거치게 한다.
  app.use("/api/public/*", canonicalPublicPathMiddleware);
};

const registerErrorHandling = (app: OpenAPIHono<HonoAppEnv>) => {
  app.notFound((c) => notFound(c));
  app.onError(errorHandler);
};

export const createApp = (partialDependencies?: Partial<AppDependencies>) => {
  const app = new OpenAPIHono<HonoAppEnv>({
    defaultHook: defaultValidationHook,
  });

  const dependencies = withInternalActorResolution({
    ...createDefaultDependencies(),
    ...partialDependencies,
  });

  registerSecuritySchemes(app);
  registerMiddleware(app, dependencies);
  mountDomainRouters(app, dependencies, defaultValidationHook);
  registerSystemRoutes(app, dependencies);
  registerErrorHandling(app);

  return app;
};
