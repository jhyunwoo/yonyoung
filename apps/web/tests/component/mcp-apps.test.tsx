import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { use, useState, type ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MCP_CLIENT_LIST_LIMIT,
  type ApiMcpClient,
  type ApiMcpConnection,
} from "@yonyoung/contracts/mcp";
import { renderWithDashboardProviders } from "@/tests/setup/dashboard-providers";

const mocks = vi.hoisted(() => ({
  role: "president",
  refresh: vi.fn(),
  getMcpClients: vi.fn(),
  getMcpConnections: vi.fn(),
  revoke: vi.fn(),
  deleteRegistration: vi.fn(),
  deleteClient: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/features/auth/server/auth-guard", () => ({
  serverAuthGuard: {
    requireAdminPageAccess: async () => ({ user: { role: mocks.role } }),
  },
}));
vi.mock("@/features/dashboard/server/admin-read-service", () => ({
  getMcpOverview: async () => ({
    ok: false,
    error: { reason: "request_failed", message: "생략", status: null },
  }),
  getMcpClients: mocks.getMcpClients,
  getMcpConnections: mocks.getMcpConnections,
}));
vi.mock("@/features/dashboard/actions/mcp", () => ({
  revokeMcpConnectionAction: mocks.revoke,
  deleteMcpRegistrationAction: mocks.deleteRegistration,
  deleteMcpClientAction: mocks.deleteClient,
}));

import McpGuidePage from "@/app/(dashboard)/dashboard/mcp/page";

const connectionOf = (name: string): ApiMcpConnection => ({
  clientId: name,
  clientName: name,
  clientUri: null,
  scopes: ["mcp"],
  connectedAt: "2030-01-01T00:00:00.000Z",
  updatedAt: "2030-01-01T00:00:00.000Z",
});

const clientOf = (name: string, overrides: Partial<ApiMcpClient> = {}): ApiMcpClient => ({
  clientId: name,
  clientName: name,
  clientUri: null,
  redirectHosts: ["claude.ai"],
  createdAt: "2030-01-01T00:00:00.000Z",
  connectedUserCount: 1,
  lastAuthorizedAt: "2030-01-02T00:00:00.000Z",
  ...overrides,
});

/** 서버가 지금 가진 목록. 다음에 페이지를 읽을 때 이 값이 온다. */
const serveLists = (connections: string[], clients: ApiMcpClient[]) => {
  mocks.getMcpConnections.mockResolvedValue({
    ok: true,
    data: connections.map(connectionOf),
  });
  mocks.getMcpClients.mockResolvedValue({ ok: true, data: clients });
};

/**
 * 라우터의 새로고침을 흉내 낸다. 새 페이지가 올 때까지 이전 화면을 둔 채 전환이 끝나지 않고,
 * releaseRefresh를 불러야 새 페이지가 도착한다.
 */
let releaseRefresh: () => Promise<void>;

const renderPage = async () => {
  const firstPage = await McpGuidePage();
  const Harness = () => {
    const [page, setPage] = useState<ReactElement | Promise<ReactElement>>(firstPage);
    mocks.refresh.mockImplementation(() => {
      const { promise, resolve } = Promise.withResolvers<ReactElement>();
      releaseRefresh = () => act(async () => resolve(await McpGuidePage()));
      setPage(promise);
    });
    return page instanceof Promise ? use(page) : page;
  };
  renderWithDashboardProviders(<Harness />);
};

const cardOf = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("section")!);
const rowsOf = (title: string) =>
  cardOf(title)
    .queryAllByRole("listitem")
    .map((row) => row.querySelector("span > span")?.textContent);
// 확인창은 닫히는 동안에도 DOM에 남으므로 카드 안의 버튼만 센다.
const actionButtons = () =>
  ["연결된 앱", "등록된 앱"].flatMap((card) => cardOf(card).queryAllByRole("button"));

const clickAndAccept = async (card: string, button: string) => {
  const user = userEvent.setup();
  await user.click(cardOf(card).getAllByRole("button", { name: button })[0]!);
  await user.click(await screen.findByTestId("confirm-dialog-accept"));
};

const failure = (status: number) => ({
  ok: false,
  errorMessage: "서버 오류 문구",
  status,
  code: "ERROR",
  requestId: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.role = "president";
  serveLists(["앱1", "앱2"], [clientOf("앱1"), clientOf("앱2")]);
});

describe("AI 연결의 앱 목록", () => {
  it.each([
    ["president", true],
    ["vice_president", true],
    ["manager", false],
    ["regular_member", false],
  ])("%s에게 등록된 앱을 보여주는지: %s", async (role, isShown) => {
    mocks.role = role;
    await renderPage();
    expect(screen.queryByRole("heading", { name: "등록된 앱" }) !== null).toBe(isShown);
    expect(mocks.getMcpClients).toHaveBeenCalledTimes(isShown ? 1 : 0);
  });

  it("삭제한 뒤 새 목록이 올 때까지 두 카드의 버튼을 모두 막는다", async () => {
    mocks.deleteClient.mockResolvedValue({ ok: true, data: undefined });
    await renderPage();
    expect(actionButtons()).toHaveLength(6);

    await clickAndAccept("등록된 앱", "삭제");
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("앱1 등록을 삭제했습니다")).toBeInTheDocument();
    for (const button of actionButtons()) {
      expect(button).toBeDisabled();
    }

    serveLists(["앱2"], [clientOf("앱2")]);
    await releaseRefresh();
    expect(rowsOf("연결된 앱")).toEqual(["앱2"]);
    expect(rowsOf("등록된 앱")).toEqual(["앱2"]);
    for (const button of actionButtons()) {
      expect(button).toBeEnabled();
    }
  });

  it("확인을 취소하면 버튼이 다시 눌리고 목록을 다시 읽지 않는다", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(cardOf("연결된 앱").getAllByRole("button", { name: "앱 삭제" })[0]!);
    await user.click(await screen.findByTestId("confirm-dialog-cancel"));

    await waitFor(() => expect(actionButtons()[0]).toBeEnabled());
    expect(mocks.deleteRegistration).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it.each([
    ["연결된 앱", "연결 해제", mocks.revoke, "연결을 해제하지 못했습니다"],
    ["연결된 앱", "앱 삭제", mocks.deleteRegistration, "앱을 삭제하지 못했습니다"],
    ["등록된 앱", "삭제", mocks.deleteClient, "등록을 삭제하지 못했습니다"],
  ])("%s의 %s가 404면 알리고 목록을 다시 읽는다", async (card, button, action, title) => {
    action.mockResolvedValue(failure(404));
    await renderPage();

    await clickAndAccept(card, button);
    expect(await screen.findByText(title)).toBeInTheDocument();
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));

    serveLists(["앱2"], [clientOf("앱2")]);
    await releaseRefresh();
    expect(rowsOf(card)).toEqual(["앱2"]);
  });

  it("다른 오류면 목록을 그대로 두고 다시 누를 수 있다", async () => {
    mocks.deleteClient.mockResolvedValue(failure(500));
    await renderPage();

    await clickAndAccept("등록된 앱", "삭제");
    expect(await screen.findByText("등록을 삭제하지 못했습니다")).toBeInTheDocument();
    await waitFor(() => expect(actionButtons()[0]).toBeEnabled());
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(rowsOf("등록된 앱")).toEqual(["앱1", "앱2"]);
  });

  it("마지막 인증 시각을 보여주고, 없으면 인증 기록이 없다고 알린다", async () => {
    serveLists([], [clientOf("앱1"), clientOf("앱2", { lastAuthorizedAt: null })]);
    await renderPage();
    const [authorized, never] = cardOf("등록된 앱").getAllByRole("listitem");
    expect(authorized).toHaveTextContent("마지막 인증 2030년 1월 2일");
    expect(never).toHaveTextContent("인증 기록 없음");
  });

  it("목록이 상한에 닿았을 때만 일부만 보인다고 알린다", async () => {
    const notice = "연결된 앱과 최근 등록된 앱 500개까지만 보입니다.";
    const clients = Array.from({ length: MCP_CLIENT_LIST_LIMIT }, (_, index) =>
      clientOf(`앱${index}`),
    );
    serveLists([], clients.slice(1));
    await renderPage();
    expect(screen.queryByText(notice)).toBeNull();

    serveLists([], clients);
    await act(async () => mocks.refresh());
    await releaseRefresh();
    expect(screen.getByText(notice)).toBeInTheDocument();
  });
});
