import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HomeHeroTargetOption } from "@/features/dashboard/settings/home-hero-options";

const refreshMock = vi.hoisted(() => vi.fn());
const updateSiteSettingsMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/features/dashboard/api/admin-api/resources", () => ({
  adminResourceApi: {
    updateSiteSettings: updateSiteSettingsMock,
  },
}));

import HomeHeroSettingsForm from "@/app/(dashboard)/dashboard/settings/site/home-hero-settings-form";

// 전시·활동 id 는 UUID 다(계약이 UUID 만 받는다).
const EXH_2 = "6f1c2d3e-0000-4000-8000-000000000002";
const EXH_1 = "6f1c2d3e-0000-4000-8000-000000000001";
const EXH_DELETED = "6f1c2d3e-0000-4000-8000-0000000000ff";
const ACT_1 = "7a2b3c4d-0000-4000-8000-000000000001";
const ACT_DELETED = "7a2b3c4d-0000-4000-8000-0000000000ff";

const exhibitions: HomeHeroTargetOption[] = [
  { id: EXH_2, title: "2026 정기 사진전", dateLabel: "2026.11.01" },
  { id: EXH_1, title: "2025 정기 사진전", dateLabel: "2025.11.01" },
];
const activities: HomeHeroTargetOption[] = [
  { id: ACT_1, title: "가을 출사", dateLabel: "2026.10.03" },
];

const renderForm = (
  initialType: "latest_exhibition" | "exhibition" | "activity" | "graduation_snap",
  initialTargetId: string | null = null,
  initialExhibitionIds: string[] = [],
) =>
  render(
    <HomeHeroSettingsForm
      initialType={initialType}
      initialTargetId={initialTargetId}
      initialExhibitionIds={initialExhibitionIds}
      exhibitions={exhibitions}
      activities={activities}
    />,
  );

describe("HomeHeroSettingsForm", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    updateSiteSettingsMock.mockReset();
    updateSiteSettingsMock.mockResolvedValue({});
  });

  it("저장된 종류를 고른 상태로 시작하고, 자동 종류에는 대상 목록이 없다", () => {
    renderForm("latest_exhibition");

    expect(screen.getByTestId("home-hero-type-latest-exhibition")).toBeChecked();
    expect(screen.queryByTestId("home-hero-target")).not.toBeInTheDocument();
  });

  it("특정 전시는 최근 것부터 제목과 날짜로 여러 개 고르고 순서를 바꾼다", async () => {
    const user = userEvent.setup();
    renderForm("latest_exhibition");

    await user.click(screen.getByTestId("home-hero-type-exhibition"));
    const add = screen.getByTestId("home-hero-exhibition-add");
    expect(
      Array.from(add.querySelectorAll("option")).map((option) => option.textContent),
    ).toEqual([
      "전시를 추가하세요",
      "2026 정기 사진전 · 2026.11.01",
      "2025 정기 사진전 · 2025.11.01",
    ]);

    await user.selectOptions(add, EXH_1);
    await user.selectOptions(screen.getByTestId("home-hero-exhibition-add"), EXH_2);
    // 이미 고른 전시는 추가 목록에서 빠진다.
    expect(
      screen.getByTestId("home-hero-exhibition-add").querySelectorAll("option"),
    ).toHaveLength(1);
    expect(screen.getByTestId("home-hero-exhibition-item-0")).toHaveTextContent(
      "2025 정기 사진전",
    );

    await user.click(screen.getByRole("button", { name: "2026 정기 사진전 위로" }));
    expect(screen.getByTestId("home-hero-exhibition-item-0")).toHaveTextContent(
      "2026 정기 사진전",
    );
    await user.click(screen.getByTestId("home-hero-save"));

    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXH_2, EXH_1],
      }),
    );
    expect(
      await screen.findByText("홈 첫 화면 설정을 저장했습니다."),
    ).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalled();
  });

  it("고른 전시를 빼고, 하나도 없으면 저장하지 않는다", async () => {
    const user = userEvent.setup();
    renderForm("exhibition", null, [EXH_1]);

    await user.click(screen.getByRole("button", { name: "2025 정기 사진전 빼기" }));
    expect(screen.queryByTestId("home-hero-exhibition-item-0")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("home-hero-save"));

    expect(
      await screen.findByText("홈 히어로로 보여 줄 전시를 하나 이상 골라야 합니다."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();
  });

  it("저장된 전시가 목록에 없으면 알려 주고 빼야 저장한다", async () => {
    const user = userEvent.setup();
    renderForm("exhibition", null, [EXH_2, EXH_DELETED]);

    expect(screen.getByTestId("home-hero-exhibition-missing")).toBeInTheDocument();
    await user.click(screen.getByTestId("home-hero-save"));
    expect(
      await screen.findByText("목록에서 찾지 못한 전시를 빼 주세요."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("home-hero-exhibition-item-1-remove"));
    await user.click(screen.getByTestId("home-hero-save"));
    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [EXH_2],
      }),
    );
  });

  it("전시는 10개까지만 고를 수 있다", async () => {
    const many: HomeHeroTargetOption[] = Array.from({ length: 11 }, (_, index) => ({
      id: `6f1c2d3e-0000-4000-8000-${String(index).padStart(12, "0")}`,
      title: `전시 ${index}`,
      dateLabel: "2026.01.01",
    }));
    render(
      <HomeHeroSettingsForm
        initialType="exhibition"
        initialTargetId={null}
        initialExhibitionIds={many.slice(0, 10).map((option) => option.id)}
        exhibitions={many}
        activities={activities}
      />,
    );

    expect(screen.getByTestId("home-hero-exhibition-add")).toBeDisabled();
    expect(screen.getByTestId("home-hero-exhibition-item-9")).toBeInTheDocument();
  });

  it("대상을 고르지 않으면 저장하지 않는다", async () => {
    const user = userEvent.setup();
    renderForm("latest_exhibition");

    await user.click(screen.getByTestId("home-hero-type-activity"));
    await user.click(screen.getByTestId("home-hero-save"));

    expect(
      await screen.findByText("홈 히어로로 보여 줄 활동을 골라야 합니다."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();
  });

  it("졸업스냅으로 바꾸면 고른 대상 없이 보낸다", async () => {
    const user = userEvent.setup();
    renderForm("exhibition", null, [EXH_2]);

    expect(screen.getByTestId("home-hero-exhibition-item-0")).toHaveTextContent(
      "2026 정기 사진전",
    );
    await user.click(screen.getByTestId("home-hero-type-graduation-snap"));
    await user.click(screen.getByTestId("home-hero-save"));

    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "graduation_snap",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
      }),
    );
  });

  it("저장된 대상이 목록에 없으면 알려 주고 다시 고르게 한다", async () => {
    const user = userEvent.setup();
    renderForm("activity", ACT_DELETED);

    expect(screen.getByTestId("home-hero-target-missing")).toBeInTheDocument();
    expect(screen.getByTestId("home-hero-target")).toHaveValue("");
    await user.click(screen.getByTestId("home-hero-save"));

    expect(
      await screen.findByText("목록에 있는 활동을 골라 주세요."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByTestId("home-hero-target"), ACT_1);
    expect(screen.queryByTestId("home-hero-target-missing")).not.toBeInTheDocument();
  });
});
