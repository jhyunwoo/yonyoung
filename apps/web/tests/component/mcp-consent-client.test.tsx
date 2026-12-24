import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const consentMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/auth/client/auth-client", () => ({
  authClient: { oauth2: { consent: consentMock } },
}));

import McpConsentClient from "@/app/(dashboard)/auth/mcp-consent/consent-client";

const context = {
  client: { clientId: "client-1", name: "Claude", uri: null },
  redirectHost: "claude.ai",
  scopes: ["mcp"],
  overview: {
    serverUrl: "http://localhost:8787/mcp",
    role: "member",
    tools: [
      {
        name: "whoami",
        title: "내 정보 보기",
        description: "내 계정 정보를 조회합니다.",
        category: "account",
        readOnly: true,
        destructive: false,
        examplePrompt: "내 정보 알려줘",
      },
    ],
  },
};

const UNKNOWN_HOST_WARNING =
  "Claude나 ChatGPT가 아닌 주소입니다. 직접 연결을 시작한 게 아니라면 거절하세요.";

const DIRECT_START_NOTICE =
  "방금 직접 연결을 시작한 경우에만 허용하세요. 링크를 받아서 왔다면 거절하세요.";

const stubContext = (overrides: Partial<typeof context> = {}) =>
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { ...context, ...overrides } }),
    }),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  consentMock.mockReset();
});

describe("McpConsentClient", () => {
  it("동의 정보를 가져오다 네트워크 오류가 나면 오류 안내를 보여준다", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
    render(<McpConsentClient />);
    expect(
      await screen.findByText(
        "연결 요청을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
  });

  it("허용 처리 중 예외가 나면 버튼을 다시 쓸 수 있게 하고 안내를 보여준다", async () => {
    vi.useFakeTimers();
    stubContext();
    consentMock.mockRejectedValue(new Error("boom"));
    render(<McpConsentClient />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    const allow = screen.getByRole<HTMLButtonElement>("button", { name: "허용" });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(allow.disabled).toBe(false);

    fireEvent.click(allow);
    expect(allow.disabled).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(consentMock).toHaveBeenCalledWith({ accept: true });
    expect(screen.getByText("처리하지 못했습니다. 다시 시도해 주세요.")).toBeTruthy();
    expect(allow.disabled).toBe(false);
  });

  it("돌아갈 주소가 Claude나 ChatGPT가 아니면 경고한다", async () => {
    stubContext({ redirectHost: "claude-mcp.example" });
    render(<McpConsentClient />);
    expect(
      await screen.findByText("허용하면 claude-mcp.example(으)로 돌아갑니다."),
    ).toBeTruthy();
    expect(screen.getByText(UNKNOWN_HOST_WARNING)).toBeTruthy();
  });

  it("claude.ai로 돌아가면 경고하지 않는다", async () => {
    stubContext();
    render(<McpConsentClient />);
    expect(await screen.findByText("허용하면 claude.ai(으)로 돌아갑니다.")).toBeTruthy();
    expect(screen.queryByText(UNKNOWN_HOST_WARNING)).toBeNull();
  });

  it.each(["claude.ai", "localhost"])(
    "돌아갈 주소가 %s여도 직접 시작한 연결만 허용하라고 안내한다",
    async (redirectHost) => {
      stubContext({ redirectHost });
      render(<McpConsentClient />);
      expect(await screen.findByText(DIRECT_START_NOTICE)).toBeTruthy();
    },
  );

  it("화면이 나타난 뒤 1초 동안 허용만 막고 거절은 바로 할 수 있다", async () => {
    vi.useFakeTimers();
    let respond: (response: unknown) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn().mockReturnValue(new Promise((resolve) => (respond = resolve))),
    );
    render(<McpConsentClient />);

    // 정보를 불러오는 시간은 1초에 들어가지 않는다.
    await act(() => vi.advanceTimersByTimeAsync(5000));
    await act(async () => {
      respond({ ok: true, json: async () => ({ data: context }) });
      await vi.advanceTimersByTimeAsync(0);
    });

    const allow = screen.getByRole<HTMLButtonElement>("button", { name: "허용" });
    const deny = screen.getByRole<HTMLButtonElement>("button", { name: "거절" });
    expect(allow.disabled).toBe(true);
    expect(deny.disabled).toBe(false);

    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(allow.disabled).toBe(true);

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(allow.disabled).toBe(false);
  });

  // 두 번 클릭 공격은 동의 화면을 뒤쪽 창에 미리 띄워 두고, 첫 클릭에 앞쪽 창을 닫는다.
  it.each([
    ["창이 다시 포커스를 받으면", () => fireEvent.focus(window)],
    ["화면이 다시 보이면", () => fireEvent(document, new Event("visibilitychange"))],
  ])("%s 허용을 다시 1초 동안 막고 거절은 바로 할 수 있다", async (_label, comeBack) => {
    vi.useFakeTimers();
    stubContext();
    render(<McpConsentClient />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    const allow = screen.getByRole<HTMLButtonElement>("button", { name: "허용" });
    const deny = screen.getByRole<HTMLButtonElement>("button", { name: "거절" });
    expect(allow.disabled).toBe(false);

    comeBack();
    expect(allow.disabled).toBe(true);
    expect(deny.disabled).toBe(false);

    // 1초가 지나기 전에 또 돌아오면 그때부터 다시 센다.
    await act(() => vi.advanceTimersByTimeAsync(600));
    comeBack();
    await act(() => vi.advanceTimersByTimeAsync(999));
    expect(allow.disabled).toBe(true);
    expect(deny.disabled).toBe(false);

    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(allow.disabled).toBe(false);
  });

  it("화면이 가려질 때는 새로 세지 않는다", async () => {
    vi.useFakeTimers();
    stubContext();
    render(<McpConsentClient />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(1000));

    const visibility = vi
      .spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    visibility.mockRestore();

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "허용" }).disabled).toBe(
      false,
    );
  });

  it("화면을 떠나면 타이머와 리스너를 남기지 않는다", async () => {
    vi.useFakeTimers();
    stubContext();
    const { unmount } = render(<McpConsentClient />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.focus(window);
    unmount();
    expect(vi.getTimerCount()).toBe(0);

    fireEvent.focus(window);
    fireEvent(document, new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("승인 대기 사용자는 1초가 지나도 허용할 수 없다", async () => {
    vi.useFakeTimers();
    stubContext({ overview: { ...context.overview, role: "unverified" } });
    render(<McpConsentClient />);
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(screen.getByText("관리자 승인 대기 중")).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "허용" }).disabled).toBe(
      true,
    );
  });
});
