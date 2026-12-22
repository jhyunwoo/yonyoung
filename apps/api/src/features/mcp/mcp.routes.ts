import type { OpenAPIHono } from "@hono/zod-openapi";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { captureException } from "@sentry/cloudflare";
import type { Context } from "hono";
import { logError } from "../../shared/logging/request-log";
import type { Bindings } from "../../shared/env/bindings";
import type { Actor } from "../../shared/authorization/types";
import { resolveMcpRuntimeEnv } from "../../shared/env/runtime-env";
import { AppError } from "../../shared/errors/AppError";
import {
  requireAuthenticatedActor,
  type ActorDependencies,
} from "../../shared/http/route-guards";
import type { HonoAppEnv } from "../../shared/env/bindings";
import { buildMcpOverview } from "./exposure";
import { createInternalApiClient, type InternalDispatch } from "./internal-api";
import {
  mcpUnauthorizedResponse,
  type McpRequestAuthenticator,
} from "../../platform/auth/mcp-auth";
import type { McpConnectionStore } from "../../platform/auth/mcp-connection-store";
import { buildMcpServer } from "./mcp-server";
import type { McpToolContext } from "./tool-definition";
import { MCP_TOOL_DEFINITIONS } from "./tools";

type App = OpenAPIHono<HonoAppEnv>;

export type McpRouteDependencies = ActorDependencies & {
  authenticateMcpRequest: McpRequestAuthenticator;
  loadActorByUserId: (
    c: Context<HonoAppEnv>,
    userId: string,
  ) => Promise<Actor | null>;
  getMcpConnectionStore: (c: Context<HonoAppEnv>) => McpConnectionStore;
  verifyOAuthConsentQuery: (
    c: Context<HonoAppEnv>,
    query: string,
  ) => Promise<boolean>;
};

const PROTECTED_RESOURCE_METADATA_PATHS = [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-protected-resource/mcp",
];

const mcpForbiddenResponse = (message: string): Response =>
  new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32003, message },
      id: null,
    }),
    { status: 403, headers: { "content-type": "application/json" } },
  );

const readExecutionContext = (
  c: Context<HonoAppEnv>,
): ExecutionContext | undefined => {
  try {
    return c.executionCtx as ExecutionContext;
  } catch {
    return undefined;
  }
};

/** 등록된 앱 전체를 보고 지우는 일은 회장과 부회장만 한다. */
const assertLeadership = (actor: Actor): void => {
  if (actor.role !== "president" && actor.role !== "vice_president") {
    throw AppError.forbidden();
  }
};

/**
 * 동의 화면이 실제로 돌아갈 주소를 보여주도록 redirect_uri의 호스트를 꺼낸다.
 * 네이티브 클라이언트는 `x-app://claude.ai/cb` 같은 사설 스킴을 등록할 수 있어, https가
 * 아니면 스킴을 붙여 돌려준다. 호스트만 주면 화면이 claude.ai로 돌아간다고 안내한다.
 */
const readRedirectHost = (redirectUri: string | null): string | null => {
  if (!redirectUri) {
    return null;
  }
  try {
    const url = new URL(redirectUri);
    if (!url.host) {
      return null;
    }
    return url.protocol === "https:"
      ? url.host
      : `${url.protocol}//${url.host}`;
  } catch {
    return null;
  }
};

/**
 * 등록된 앱 목록에 보일 주소. 호스트가 없는 사설 스킴(`com.evil.app:/cb`)을 빼면 나머지 주소만
 * 가진 앱처럼 보이므로 스킴을 대신 준다.
 */
const readRedirectHostOrScheme = (redirectUri: string): string | null =>
  readRedirectHost(redirectUri) ??
  (URL.canParse(redirectUri) ? new URL(redirectUri).protocol : null);

const createMcpToolContext = (
  c: Context<HonoAppEnv>,
  input: {
    actor: Actor;
    dispatch: InternalDispatch;
  },
): McpToolContext => {
  const requestId = c.get("requestId") ?? crypto.randomUUID();
  return {
    actor: input.actor,
    requestId,
    reportError: (error, toolName) => {
      captureException(error, {
        tags: { requestId, event: "mcp.tool_failed", tool: toolName },
      });
      logError(c, error, {
        event: "mcp.tool_failed",
        requestId,
        tool: toolName,
      });
    },
    api: createInternalApiClient({
      dispatch: input.dispatch,
      env: c.env,
      executionCtx: readExecutionContext(c),
      actor: input.actor,
      origin: new URL(c.req.url).origin,
      requestId,
    }),
    webOrigin: new URL(resolveMcpRuntimeEnv(c.env).issuer).origin,
  };
};

export const registerMcpRoutes = (
  app: App,
  dependencies: McpRouteDependencies,
) => {
  const dispatch: InternalDispatch = (request, env, executionCtx) =>
    app.fetch(request, env as Bindings, executionCtx);

  // RFC 9728 메타데이터. 공개 엔드포인트라 Better Auth를 만들지 않는다(생성 시 DB 시드가 돈다).
  app.on(["GET", "HEAD"], PROTECTED_RESOURCE_METADATA_PATHS, (c) => {
    const env = resolveMcpRuntimeEnv(c.env);
    return c.json({
      resource: env.resourceUrl,
      authorization_servers: [env.issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp"],
    });
  });

  app.post("/mcp", (c) =>
    dependencies.authenticateMcpRequest(c, async (identity) => {
      const mcpEnv = resolveMcpRuntimeEnv(c.env);
      const connections = dependencies.getMcpConnectionStore(c);
      if (
        !(await connections.hasConsent(
          identity.userId,
          identity.clientId,
          identity.issuedAt,
        ))
      ) {
        return mcpUnauthorizedResponse(
          mcpEnv,
          "연결이 해제되었습니다. 커넥터를 다시 연결해 주세요.",
        );
      }

      const actor = await dependencies.loadActorByUserId(c, identity.userId);
      if (!actor) {
        return mcpUnauthorizedResponse(
          mcpEnv,
          "계정을 찾을 수 없습니다. 다시 연결해 주세요.",
        );
      }
      if (actor.role === "unverified") {
        return mcpForbiddenResponse("관리자 승인 후 사용할 수 있습니다.");
      }

      const context = createMcpToolContext(c, { actor, dispatch });
      const handler = createMcpHandler(() =>
        buildMcpServer(context, MCP_TOOL_DEFINITIONS),
      );
      return handler.fetch(c.req.raw);
    }),
  );

  app.on(["GET", "DELETE"], "/mcp", (c) =>
    c.body(null, 405, { Allow: "POST" }),
  );

  app.get("/api/mcp/tools", async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    return c.json({
      data: buildMcpOverview(
        actor.role,
        resolveMcpRuntimeEnv(c.env).resourceUrl,
      ),
    });
  });

  app.get("/api/mcp/connections", async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const connections = await dependencies
      .getMcpConnectionStore(c)
      .list(actor.id);
    return c.json({
      data: connections.map((connection) => ({
        ...connection,
        connectedAt: new Date(connection.connectedAt).toISOString(),
        updatedAt: new Date(connection.updatedAt).toISOString(),
      })),
    });
  });

  app.delete("/api/mcp/connections/:clientId", async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const revoked = await dependencies
      .getMcpConnectionStore(c)
      .revoke(actor.id, c.req.param("clientId"), Date.now());
    if (!revoked) {
      throw AppError.notFound("연결을 찾을 수 없습니다.");
    }
    return c.body(null, 204);
  });

  app.delete("/api/mcp/connections/:clientId/registration", async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const removed = await dependencies
      .getMcpConnectionStore(c)
      .removeRegistration(actor.id, c.req.param("clientId"), Date.now());
    if (!removed) {
      throw AppError.notFound("연결을 찾을 수 없습니다.");
    }
    return c.json({ data: removed });
  });

  app.get("/api/mcp/clients", async (c) => {
    assertLeadership(await requireAuthenticatedActor(c, dependencies));
    const clients = await dependencies.getMcpConnectionStore(c).listClients();
    return c.json({
      data: clients.map(
        ({ redirectUris, createdAt, lastAuthorizedAt, ...client }) => ({
          ...client,
          redirectHosts: [
            ...new Set(
              redirectUris
                .map(readRedirectHostOrScheme)
                .filter((host) => host !== null),
            ),
          ],
          createdAt:
            createdAt === null ? null : new Date(createdAt).toISOString(),
          lastAuthorizedAt:
            lastAuthorizedAt === null
              ? null
              : new Date(lastAuthorizedAt).toISOString(),
        }),
      ),
    });
  });

  app.delete("/api/mcp/clients/:clientId", async (c) => {
    assertLeadership(await requireAuthenticatedActor(c, dependencies));
    const deleted = await dependencies
      .getMcpConnectionStore(c)
      .deleteClient(c.req.param("clientId"));
    if (!deleted) {
      throw AppError.notFound("등록된 앱을 찾을 수 없습니다.");
    }
    return c.body(null, 204);
  });

  app.get("/api/mcp/consent-context", async (c) => {
    const actor = await requireAuthenticatedActor(c, dependencies);
    const query = new URL(c.req.url).search.slice(1);
    if (!(await dependencies.verifyOAuthConsentQuery(c, query))) {
      throw AppError.badRequest(
        "연결 요청이 만료되었거나 올바르지 않습니다. 처음부터 다시 연결해 주세요.",
      );
    }
    const params = new URLSearchParams(query);
    const client = await dependencies
      .getMcpConnectionStore(c)
      .getClient(params.get("client_id") ?? "");
    if (!client) {
      throw AppError.notFound("연결하려는 앱을 찾을 수 없습니다.");
    }
    return c.json({
      data: {
        client,
        redirectHost: readRedirectHost(params.get("redirect_uri")),
        scopes: (params.get("scope") ?? "").split(" ").filter(Boolean),
        overview: buildMcpOverview(
          actor.role,
          resolveMcpRuntimeEnv(c.env).resourceUrl,
        ),
      },
    });
  });
};
