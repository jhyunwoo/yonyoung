import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const reads = vi.hoisted(() => ({
  listAdminActivities: vi.fn(),
  getPublishedRecruitingPlan: vi.fn(),
  getPublishedGraduationSnap: vi.fn(),
}));
vi.mock("@/features/dashboard/server/admin-read-service", () => reads);
vi.mock("@/features/dashboard/client/admin-api", () => ({ adminResourceApi: {} }));

import DashboardCreatePostActions from "@/app/(dashboard)/_components/dashboard-create-post-actions";
import DashboardPageViewsSummary from "@/app/(dashboard)/_components/dashboard-page-views-client";
import DashboardRecentPosts from "@/app/(dashboard)/_components/dashboard-recent-posts";
import DashboardSchedule from "@/app/(dashboard)/_components/dashboard-schedule";

const kst = (value: string): number => Date.parse(`${value}+09:00`);
const NOW = kst("2026-12-30T15:00:00");

const generation = (sortOrder: number) => ({
  id: `gen-${sortOrder}`,
  name: `${sortOrder}기`,
  path: `/dashboard/${sortOrder}`,
  sortOrder,
  startDate: 0,
  endDate: 0,
  updatedAt: 0,
  updatedBy: null,
});

const ok = <T,>(data: T) => ({ ok: true as const, data });
const failed = {
  ok: false as const,
  error: { reason: "request_failed" as const, message: "실패", status: 500 },
};

const EXHIBITION = {
  id: "exh",
  title: "정기전",
  startDate: kst("2027-01-10T00:00:00"),
  endDate: kst("2027-01-14T00:00:00"),
  generationId: "gen-59",
  place: "전시장",
  placeAddress: null,
  coverImageUrl: "https://example.com/cover.jpg",
  description: "",
  createdAt: kst("2026-12-29T10:00:00"),
  updatedAt: kst("2026-12-29T10:00:00"),
  updatedBy: null,
  detailImages: [],
};

describe("DashboardCreatePostActions", () => {
  it("기수가 하나면 바로 작성 화면으로 연결한다", () => {
    render(
      <DashboardCreatePostActions
        generations={[generation(59)]}
        canManageGenerations={false}
      />,
    );

    expect(screen.getByRole("link", { name: "활동 올리기" })).toHaveAttribute(
      "href",
      "/dashboard/59/activities/new",
    );
    expect(screen.getByRole("link", { name: "전시 올리기" })).toHaveAttribute(
      "href",
      "/dashboard/59/exhibitions/new",
    );
  });

  it("기수가 여럿이면 최신 기수부터 고르게 하고 Escape로 닫으면 버튼으로 돌아온다", async () => {
    const user = userEvent.setup();
    render(
      <DashboardCreatePostActions
        generations={[generation(58), generation(59)]}
        canManageGenerations
      />,
    );
    const button = screen.getByRole("button", { name: "전시 올리기" });
    expect(button).toHaveAttribute("aria-expanded", "false");

    await user.click(button);

    expect(
      screen
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["59기", "/dashboard/59/exhibitions/new"],
      ["58기", "/dashboard/58/exhibitions/new"],
    ]);

    await user.tab();
    expect(screen.getByRole("link", { name: "59기" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it("다른 곳을 누르면 기수 목록을 닫는다", async () => {
    const user = userEvent.setup();
    render(
      <DashboardCreatePostActions
        generations={[generation(58), generation(59)]}
        canManageGenerations
      />,
    );

    await user.click(screen.getByRole("button", { name: "활동 올리기" }));
    expect(screen.getAllByRole("link")).toHaveLength(2);
    await user.click(document.body);

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  // 떠난 화면은 상태를 간직한 채 보관된다. 닫지 않으면 뒤로 왔을 때 메뉴가 열려 있다.
  it("기수를 고르면 목록을 닫는다", async () => {
    const user = userEvent.setup();
    render(
      <DashboardCreatePostActions
        generations={[generation(58), generation(59)]}
        canManageGenerations
      />,
    );

    await user.click(screen.getByRole("button", { name: "활동 올리기" }));
    fireEvent.click(screen.getByRole("link", { name: "59기" }));

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("키보드로 목록을 벗어나면 닫는다", async () => {
    const user = userEvent.setup();
    render(
      <DashboardCreatePostActions
        generations={[generation(58), generation(59)]}
        canManageGenerations
      />,
    );

    await user.click(screen.getByRole("button", { name: "활동 올리기" }));
    await user.tab();
    await user.tab();
    expect(screen.getByRole("link", { name: "58기" })).toHaveFocus();
    await user.tab();

    expect(screen.getByRole("button", { name: "전시 올리기" })).toHaveFocus();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("기수를 읽지 못한 것을 기수가 없는 것으로 보여 주지 않는다", () => {
    render(
      <DashboardCreatePostActions generations={null} canManageGenerations={false} />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "기수 목록을 불러오지 못했습니다",
    );
    expect(screen.queryByText(/배정을 요청/)).not.toBeInTheDocument();
  });

  it("올릴 기수가 없으면 역할에 맞게 다음 할 일을 알려 준다", () => {
    const { rerender } = render(
      <DashboardCreatePostActions generations={[]} canManageGenerations={false} />,
    );
    expect(screen.getByText(/회장단에게 배정을 요청해 주세요/)).toBeInTheDocument();

    rerender(<DashboardCreatePostActions generations={[]} canManageGenerations />);
    expect(screen.getByRole("link", { name: "전체 기수 관리" })).toHaveAttribute(
      "href",
      "/dashboard/settings/generations",
    );
  });
});

describe("DashboardSchedule", () => {
  const renderSchedule = async (
    exhibitions: unknown = ok([]),
    canManageSettings = true,
  ) =>
    render(
      await DashboardSchedule({
        exhibitionsRequest: Promise.resolve(exhibitions) as never,
        generationsRequest: Promise.resolve([generation(59)]),
        canManageSettings,
        nowMs: NOW,
      }),
    );

  beforeEach(() => {
    reads.getPublishedRecruitingPlan.mockResolvedValue(ok(null));
    reads.getPublishedGraduationSnap.mockResolvedValue(ok({ version: 0 }));
  });

  it("남은 날과 기간을 함께 보여 주고 관리 화면으로 연결한다", async () => {
    await renderSchedule(ok([EXHIBITION]));

    const link = screen.getByRole("link", { name: /정기전/ });
    expect(link).toHaveAttribute("href", "/dashboard/59/exhibitions/exh");
    expect(link).toHaveTextContent("전시 · 1월 10일 - 1월 14일");
    expect(link).toHaveTextContent("11일 뒤 시작");
  });

  it("하나를 읽지 못해도 나머지를 보여 주고 무엇을 못 읽었는지 알린다", async () => {
    reads.getPublishedRecruitingPlan.mockResolvedValue(failed);
    reads.getPublishedGraduationSnap.mockResolvedValue(failed);
    await renderSchedule(ok([EXHIBITION]));

    expect(screen.getByRole("link", { name: /정기전/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "모집·졸업스냅 일정을 불러오지 못했습니다",
    );
  });

  it("읽지 못한 것을 일이 없는 것으로 보여 주지 않는다", async () => {
    await renderSchedule(failed);

    expect(screen.getByRole("status")).toHaveTextContent(
      "전시 일정을 불러오지 못했습니다",
    );
    expect(
      screen.queryByText("진행 중이거나 예정된 일이 없습니다"),
    ).not.toBeInTheDocument();
  });

  it("일이 없으면 회장단에게만 모집 계획 세우기를 권한다", async () => {
    const { unmount } = await renderSchedule();
    expect(screen.getByText("진행 중이거나 예정된 일이 없습니다")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "모집 계획 세우기" })).toHaveAttribute(
      "href",
      "/dashboard/settings/recruiting",
    );
    unmount();

    await renderSchedule(ok([]), false);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

describe("DashboardRecentPosts", () => {
  const renderRecentPosts = async (
    exhibitions: unknown,
    generations: ReturnType<typeof generation>[] | null = [generation(59)],
  ) =>
    render(
      await DashboardRecentPosts({
        exhibitionsRequest: Promise.resolve(exhibitions) as never,
        generationsRequest: Promise.resolve(generations),
        canCreatePosts: true,
        nowMs: NOW,
      }),
    );

  it("종류, 새 글인지, 기수, 올린 사람, 날짜를 보여 준다", async () => {
    reads.listAdminActivities.mockResolvedValue(
      ok([
        {
          ...EXHIBITION,
          id: "act",
          title: "겨울 출사",
          updatedAt: NOW,
          updatedBy: {
            id: "u",
            name: null,
            familyName: "김",
            givenName: "연영",
            role: "manager",
          },
        },
      ]),
    );
    await renderRecentPosts(ok([EXHIBITION]));

    const [activity, exhibition] = screen.getAllByRole("listitem");
    expect(within(activity!).getByRole("link")).toHaveAttribute(
      "href",
      "/dashboard/59/activities/act",
    );
    expect(activity).toHaveTextContent("활동겨울 출사수정 · 59기 · 김연영 · 오늘");
    expect(exhibition).toHaveTextContent("전시정기전새 글 · 59기 · 어제");
  });

  it("한쪽을 읽지 못하면 나머지를 보여 주고 알린다", async () => {
    reads.listAdminActivities.mockResolvedValue(failed);
    await renderRecentPosts(ok([EXHIBITION]));

    expect(screen.getByText("정기전")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("활동을 불러오지 못했습니다");
  });

  it("올린 글이 없으면 첫 글을 올리도록 안내한다", async () => {
    reads.listAdminActivities.mockResolvedValue(ok([]));
    await renderRecentPosts(ok([]));

    expect(screen.getByText("아직 올린 글이 없습니다")).toBeInTheDocument();
  });

  it("기수를 읽지 못하면 글이나 기수가 없다고 하지 않고 알린다", async () => {
    reads.listAdminActivities.mockResolvedValue(ok([]));
    await renderRecentPosts(ok([EXHIBITION]), null);

    expect(screen.getByRole("status")).toHaveTextContent(
      "기수 목록을 불러오지 못했습니다",
    );
    expect(screen.queryByText(/없습니다/)).not.toBeInTheDocument();
  });

  it("볼 수 있는 기수가 없는 것을 올린 글이 없는 것으로 보여 주지 않는다", async () => {
    reads.listAdminActivities.mockResolvedValue(ok([]));
    await renderRecentPosts(ok([EXHIBITION]), []);

    expect(screen.getByText("볼 수 있는 기수가 없습니다")).toBeInTheDocument();
    expect(screen.queryByText("아직 올린 글이 없습니다")).not.toBeInTheDocument();
  });
});

describe("DashboardPageViewsSummary", () => {
  const stats = (today: [number, number], week: [number, number]) => ({
    today: { count: today[0], prevCount: today[1] },
    thisWeek: { count: week[0], prevCount: week[1] },
    dailyTrend: [],
  });

  it("방문 수와 이전 기간과의 차이를 보여 주고 방문 통계로 연결한다", () => {
    render(<DashboardPageViewsSummary initialStats={stats([12, 9], [80, 1080])} />);

    const [today, week] = screen.getAllByRole("link");
    expect(today).toHaveAttribute("href", "/dashboard/stats");
    expect(today).toHaveTextContent("오늘 방문12어제보다 +3");
    expect(week).toHaveTextContent("이번 주 방문80지난주보다 -1,000");
  });

  it("차이가 없으면 같다고 쓴다", () => {
    render(<DashboardPageViewsSummary initialStats={stats([0, 0], [5, 5])} />);

    expect(screen.getByText("어제와 같음")).toBeInTheDocument();
    expect(screen.getByText("지난주와 같음")).toBeInTheDocument();
  });

  it("읽지 못하면 0으로 보여 주지 않는다", () => {
    render(<DashboardPageViewsSummary initialStats={null} />);

    expect(screen.getAllByText("방문 수를 불러오지 못했습니다")).toHaveLength(2);
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });
});
