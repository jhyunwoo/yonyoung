import type { ServerResponse } from "node:http";
import { MCP_TOOL_CATALOG } from "@yonyoung/contracts/mcp";
import type { MockRole } from "./contracts";

type McpHandlerContext = {
  pathname: string;
  method: string;
  response: ServerResponse;
  role: MockRole;
  namespace: string;
  sendData: <T>(response: ServerResponse, data: T, status?: number) => void;
  sendError: (
    response: ServerResponse,
    status: number,
    code: "FORBIDDEN" | "NOT_FOUND",
    message: string,
  ) => void;
};

const MOCK_ROLE_TO_CORE: Record<Exclude<MockRole, "guest">, string> = {
  unverified: "unverified",
  member: "regular_member",
  manager: "manager",
  vice_president: "vice_president",
  president: "president",
};

// 모의 서버는 권한 매트릭스를 다시 구현하지 않는다. 부원은 읽기 도구, 그 위는 전체로 근사한다.
const toolsFor = (role: MockRole) =>
  MCP_TOOL_CATALOG.filter((tool) =>
    role === "unverified" ? false : role === "member" ? tool.readOnly : true,
  ).map(
    ({ name, title, description, category, readOnly, destructive, examplePrompt }) => ({
      name,
      title,
      description,
      category,
      readOnly,
      destructive,
      examplePrompt,
    }),
  );

// 휴대폰 너비에서 줄바꿈을 확인하기 위한 긴 주소. mcp-mobile 네임스페이스에만 쓴다.
const LONG_SERVER_URL =
  "https://api.yonyoung.example/mcp/with/a/deliberately/long/path/segment/for/wrapping/tests";

const connectionsByNamespace = new Map<string, Set<string>>();

const connectionsOf = (namespace: string) => {
  let set = connectionsByNamespace.get(namespace);
  if (!set) {
    set = new Set(["claude-client"]);
    connectionsByNamespace.set(namespace, set);
  }
  return set;
};

type MockMcpClient = {
  clientName: string;
  redirectHosts: string[];
  /** 나 말고 이 앱을 연결한 부원 수. mcp-shared 네임스페이스에서만 0이 아니다. */
  otherUserCount: number;
  lastAuthorizedAt: string | null;
};

const clientsByNamespace = new Map<string, Map<string, MockMcpClient>>();

// unused-client는 이름만 Claude인 채 등록되고 아무도 연결하지 않은 앱이다.
const clientsOf = (namespace: string) => {
  let clients = clientsByNamespace.get(namespace);
  if (!clients) {
    // 휴대폰 너비에서 줄바꿈을 확인하기 위한, 공백 없는 긴 이름과 주소.
    const long = namespace.startsWith("mcp-mobile") ? "very-long-name-".repeat(8) : "";
    clients = new Map([
      [
        "claude-client",
        {
          clientName: "Claude",
          redirectHosts: ["claude.ai"],
          otherUserCount: namespace.startsWith("mcp-shared") ? 1 : 0,
          lastAuthorizedAt: "2030-01-02T00:00:00.000Z",
        },
      ],
      [
        "unused-client",
        {
          clientName: `Claude${long}`,
          redirectHosts: [`${long}evil.example`],
          otherUserCount: 0,
          lastAuthorizedAt: null,
        },
      ],
    ]);
    clientsByNamespace.set(namespace, clients);
  }
  return clients;
};

export const handleMcpRoutes = (ctx: McpHandlerContext): boolean => {
  const { pathname, method, response, role, namespace, sendData, sendError } = ctx;
  if (!pathname.startsWith("/api/mcp/") || role === "guest") {
    return false;
  }
  const overview = {
    serverUrl: namespace.startsWith("mcp-mobile")
      ? LONG_SERVER_URL
      : "https://api.yonyoung.example/mcp",
    role: MOCK_ROLE_TO_CORE[role],
    tools: toolsFor(role),
  };

  if (pathname === "/api/mcp/tools" && method === "GET") {
    sendData(response, overview);
    return true;
  }
  if (pathname === "/api/mcp/connections" && method === "GET") {
    sendData(
      response,
      [...connectionsOf(namespace)].map((clientId) => ({
        clientId,
        clientName: "Claude",
        clientUri: "https://claude.ai",
        scopes: ["openid", "mcp"],
        connectedAt: "2030-01-01T00:00:00.000Z",
        updatedAt: "2030-01-02T00:00:00.000Z",
      })),
    );
    return true;
  }
  const registrationMatch = /^\/api\/mcp\/connections\/([^/]+)\/registration$/.exec(
    pathname,
  );
  if (registrationMatch && method === "DELETE") {
    const clientId = decodeURIComponent(registrationMatch[1] ?? "");
    if (!connectionsOf(namespace).delete(clientId)) {
      sendError(response, 404, "NOT_FOUND", "연결을 찾을 수 없습니다.");
      return true;
    }
    const clients = clientsOf(namespace);
    sendData(response, {
      clientDeleted:
        clients.get(clientId)?.otherUserCount === 0 && clients.delete(clientId),
    });
    return true;
  }
  if (
    pathname.startsWith("/api/mcp/clients") &&
    role !== "president" &&
    role !== "vice_president"
  ) {
    sendError(response, 403, "FORBIDDEN", "권한이 없습니다.");
    return true;
  }
  if (pathname === "/api/mcp/clients" && method === "GET") {
    sendData(
      response,
      [...clientsOf(namespace)].map(([clientId, { otherUserCount, ...client }]) => ({
        ...client,
        clientId,
        clientUri: null,
        createdAt: "2030-01-01T00:00:00.000Z",
        connectedUserCount:
          otherUserCount + (connectionsOf(namespace).has(clientId) ? 1 : 0),
      })),
    );
    return true;
  }
  if (pathname.startsWith("/api/mcp/clients/") && method === "DELETE") {
    const clientId = decodeURIComponent(pathname.split("/").pop() ?? "");
    if (!clientsOf(namespace).delete(clientId)) {
      sendError(response, 404, "NOT_FOUND", "등록된 앱을 찾을 수 없습니다.");
      return true;
    }
    connectionsOf(namespace).delete(clientId);
    response.statusCode = 204;
    response.end();
    return true;
  }
  if (pathname.startsWith("/api/mcp/connections/") && method === "DELETE") {
    const clientId = decodeURIComponent(pathname.split("/").pop() ?? "");
    if (!connectionsOf(namespace).delete(clientId)) {
      sendError(response, 404, "NOT_FOUND", "연결을 찾을 수 없습니다.");
      return true;
    }
    response.statusCode = 204;
    response.end();
    return true;
  }
  if (pathname === "/api/mcp/consent-context" && method === "GET") {
    sendData(response, {
      client: { clientId: "claude-client", name: "Claude", uri: "https://claude.ai" },
      redirectHost: "claude.ai",
      scopes: ["openid", "mcp"],
      overview,
    });
    return true;
  }
  return false;
};
