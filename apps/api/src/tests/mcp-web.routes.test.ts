import { apiMcpClientSchema } from "@yonyoung/contracts/mcp";
import { describe, expect, it } from "vitest";
import { createMemoryMcpConnectionStore } from "../platform/auth/mcp-connection-store";
import { IDs, createActor, createTestApp } from "./test-helpers";

const createWebApp = (input: {
  actor: ReturnType<typeof createActor> | null;
  verified?: boolean;
}) => {
  const connections = createMemoryMcpConnectionStore(
    [
      {
        userId: IDs.manager,
        clientId: "claude-client",
        clientName: "Claude",
        connectedAt: Date.parse("2030-01-01T00:00:00.000Z"),
      },
    ],
    [
      {
        clientId: "unused-client",
        clientName: "Claude",
        redirectUris: [
          "https://evil.example/cb",
          "https://evil.example/other",
          "http://localhost:3334/cb",
          "com.evil.app:/cb",
          "not-a-url",
        ],
        createdAt: Date.parse("2030-01-02T00:00:00.000Z"),
      },
    ],
  );
  return {
    connections,
    app: createTestApp({
      actor: input.actor,
      overrides: {
        getMcpConnectionStore: () => connections,
        verifyOAuthConsentQuery: async () => input.verified ?? true,
      },
    }),
  };
};

describe("GET /api/mcp/tools", () => {
  it("로그인하지 않으면 401이다", async () => {
    const { app } = createWebApp({ actor: null });
    expect((await app.request("/api/mcp/tools")).status).toBe(401);
  });

  it("역할에 맞는 도구와 커넥터 URL을 준다", async () => {
    const { app } = createWebApp({ actor: createActor("regular_member") });
    const body = (await (await app.request("/api/mcp/tools")).json()) as {
      data: { serverUrl: string; role: string; tools: Array<{ name: string }> };
    };
    expect(body.data.serverUrl).toBe("http://localhost:8787/mcp");
    expect(body.data.role).toBe("regular_member");
    const names = body.data.tools.map((tool) => tool.name);
    expect(names).toContain("whoami");
    expect(names).not.toContain("dashboard_overview");
  });

  it("승인 대기 사용자는 빈 목록을 받는다", async () => {
    const { app } = createWebApp({ actor: createActor("unverified") });
    const body = (await (await app.request("/api/mcp/tools")).json()) as {
      data: { tools: unknown[] };
    };
    expect(body.data.tools).toEqual([]);
  });
});

describe("/api/mcp/connections", () => {
  it("내 연결만 보여주고 해제한다", async () => {
    const { app, connections } = createWebApp({ actor: createActor("manager", IDs.manager) });
    const list = (await (await app.request("/api/mcp/connections")).json()) as {
      data: Array<{ clientId: string; clientName: string }>;
    };
    expect(list.data).toMatchObject([{ clientId: "claude-client", clientName: "Claude" }]);

    const removed = await app.request("/api/mcp/connections/claude-client", { method: "DELETE" });
    expect(removed.status).toBe(204);
    expect(await connections.hasConsent(IDs.manager, "claude-client")).toBe(false);
  });

  it("다른 사람의 연결은 404다", async () => {
    const { app } = createWebApp({ actor: createActor("regular_member", IDs.member) });
    const removed = await app.request("/api/mcp/connections/claude-client", { method: "DELETE" });
    expect(removed.status).toBe(404);
  });
});

describe("DELETE /api/mcp/connections/:clientId/registration", () => {
  const remove = (app: ReturnType<typeof createTestApp>, clientId = "claude-client") =>
    app.request(`/api/mcp/connections/${clientId}/registration`, { method: "DELETE" });

  it("로그인하지 않으면 401이다", async () => {
    const { app } = createWebApp({ actor: null });
    expect((await remove(app)).status).toBe(401);
  });

  it("나만 쓰는 앱이면 등록까지 지운다", async () => {
    const { app, connections } = createWebApp({ actor: createActor("manager", IDs.manager) });
    const removed = await remove(app);
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ data: { clientDeleted: true } });
    expect(await connections.hasConsent(IDs.manager, "claude-client")).toBe(false);
    expect(await connections.getClient("claude-client")).toBeNull();
  });

  it("다른 부원도 쓰는 앱이면 내 연결만 해제한다", async () => {
    const connections = createMemoryMcpConnectionStore([
      { userId: IDs.manager, clientId: "claude-client", clientName: "Claude" },
      { userId: IDs.member, clientId: "claude-client", clientName: "Claude" },
    ]);
    const app = createTestApp({
      actor: createActor("regular_member", IDs.member),
      overrides: { getMcpConnectionStore: () => connections },
    });
    const removed = await remove(app);
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ data: { clientDeleted: false } });
    expect(await connections.hasConsent(IDs.member, "claude-client")).toBe(false);
    expect(await connections.hasConsent(IDs.manager, "claude-client")).toBe(true);
  });

  it("내가 연결하지 않은 앱은 회장이라도 404고 등록이 남는다", async () => {
    const { app, connections } = createWebApp({ actor: createActor("president", IDs.president) });
    expect((await remove(app)).status).toBe(404);
    expect((await remove(app, "unused-client")).status).toBe(404);
    expect((await connections.listClients()).map((client) => client.clientId)).toEqual([
      "unused-client",
      "claude-client",
    ]);
  });
});

describe("/api/mcp/clients", () => {
  it("로그인하지 않으면 401이다", async () => {
    const { app } = createWebApp({ actor: null });
    expect((await app.request("/api/mcp/clients")).status).toBe(401);
    expect(
      (await app.request("/api/mcp/clients/claude-client", { method: "DELETE" })).status,
    ).toBe(401);
  });

  it.each(["unverified", "regular_member", "manager"] as const)(
    "%s는 보거나 지울 수 없다",
    async (role) => {
      const { app, connections } = createWebApp({ actor: createActor(role, IDs.manager) });
      expect((await app.request("/api/mcp/clients")).status).toBe(403);
      expect(
        (await app.request("/api/mcp/clients/claude-client", { method: "DELETE" })).status,
      ).toBe(403);
      expect(await connections.hasConsent(IDs.manager, "claude-client")).toBe(true);
    },
  );

  it("회장은 한 번도 안 쓰인 앱까지 돌아갈 주소와 함께 본다", async () => {
    const { app } = createWebApp({ actor: createActor("president", IDs.president) });
    const response = await app.request("/api/mcp/clients");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: unknown[] };
    expect(body.data.map((client) => apiMcpClientSchema.strict().parse(client))).toEqual([
      {
        clientId: "unused-client",
        clientName: "Claude",
        clientUri: null,
        // 같은 호스트는 한 번만, https가 아니면 스킴까지, 호스트가 없으면 스킴만 준다.
        redirectHosts: ["evil.example", "http://localhost:3334", "com.evil.app:"],
        createdAt: "2030-01-02T00:00:00.000Z",
        connectedUserCount: 0,
        lastAuthorizedAt: null,
      },
      {
        clientId: "claude-client",
        clientName: "Claude",
        clientUri: null,
        redirectHosts: [],
        createdAt: null,
        connectedUserCount: 1,
        lastAuthorizedAt: "2030-01-01T00:00:00.000Z",
      },
    ]);
  });

  it.each(["president", "vice_president"] as const)(
    "%s가 지우면 모든 사람의 연결이 끊기고, 없는 앱은 404다",
    async (role) => {
      const { app, connections } = createWebApp({
        actor: createActor(role, IDs.president),
      });
      const remove = () =>
        app.request("/api/mcp/clients/claude-client", { method: "DELETE" });
      expect((await app.request("/api/mcp/clients")).status).toBe(200);
      expect((await remove()).status).toBe(204);
      expect(await connections.hasConsent(IDs.manager, "claude-client")).toBe(false);
      expect((await remove()).status).toBe(404);
    },
  );
});

describe("GET /api/mcp/consent-context", () => {
  const query = "client_id=claude-client&scope=openid+mcp&exp=1&sig=abc";

  it("서명이 맞으면 앱 이름과 내 도구를 준다", async () => {
    const { app } = createWebApp({ actor: createActor("manager", IDs.manager) });
    const response = await app.request(`/api/mcp/consent-context?${query}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { client: { name: string }; scopes: string[]; overview: { tools: unknown[] } };
    };
    expect(body.data.client.name).toBe("Claude");
    expect(body.data.scopes).toEqual(["openid", "mcp"]);
    expect(body.data.overview.tools.length).toBeGreaterThan(0);
  });

  it("돌아갈 redirect_uri의 호스트를 준다", async () => {
    const { app } = createWebApp({ actor: createActor("manager", IDs.manager) });
    const redirectHostOf = async (extra: string) => {
      const response = await app.request(`/api/mcp/consent-context?${query}${extra}`);
      return ((await response.json()) as { data: { redirectHost: string | null } }).data
        .redirectHost;
    };
    const redirect = encodeURIComponent("https://evil.example:8443/callback?x=1");
    expect(await redirectHostOf(`&redirect_uri=${redirect}`)).toBe("evil.example:8443");
    // https가 아니면 호스트만으로는 claude.ai처럼 보일 수 있어 스킴까지 돌려준다.
    expect(
      await redirectHostOf(
        `&redirect_uri=${encodeURIComponent("x-evil://claude.ai/cb")}`,
      ),
    ).toBe("x-evil://claude.ai");
    expect(await redirectHostOf("&redirect_uri=not-a-url")).toBeNull();
    expect(await redirectHostOf("&redirect_uri=com.evil.app%3A%2Fcb")).toBeNull();
    expect(await redirectHostOf("")).toBeNull();
  });

  it("서명이 틀리면 400이다", async () => {
    const { app } = createWebApp({ actor: createActor("manager", IDs.manager), verified: false });
    expect((await app.request(`/api/mcp/consent-context?${query}`)).status).toBe(400);
  });
});
