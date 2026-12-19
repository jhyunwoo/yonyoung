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

type FormProps = Parameters<typeof HomeHeroSettingsForm>[0];

const renderForm = (props: Partial<FormProps> = {}) =>
  render(
    <HomeHeroSettingsForm
      initialType="latest_exhibition"
      initialTargetId={null}
      initialExhibitionIds={[]}
      initialItems={[]}
      exhibitions={exhibitions}
      activities={activities}
      {...props}
    />,
  );

const itemTexts = () =>
  screen
    .getAllByTestId(/^home-hero-item-\d+$/)
    .map((item) => item.textContent?.replace(/위로아래로빼기$/, ""));

describe("HomeHeroSettingsForm", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    updateSiteSettingsMock.mockReset();
    updateSiteSettingsMock.mockResolvedValue({});
  });

  it("종류는 최근 전시(자동)와 직접 고르기 둘이고, 자동에는 목록이 없다", () => {
    renderForm();

    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByTestId("home-hero-type-latest-exhibition")).toBeChecked();
    expect(screen.queryByTestId("home-hero-items")).not.toBeInTheDocument();
  });

  it("직접 고르기는 전시·활동·졸업스냅을 한 select 의 묶음에서 섞어 고르고 순서를 바꿔 저장한다", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByTestId("home-hero-type-custom"));
    const add = screen.getByTestId("home-hero-item-add");
    expect(
      Array.from(add.querySelectorAll("optgroup")).map((group) => [
        group.label,
        Array.from(group.querySelectorAll("option")).map((option) => option.textContent),
      ]),
    ).toEqual([
      ["전시", ["2026 정기 사진전 · 2026.11.01", "2025 정기 사진전 · 2025.11.01"]],
      ["활동", ["가을 출사 · 2026.10.03"]],
      ["졸업스냅", ["졸업스냅 프로젝트"]],
    ]);

    await user.selectOptions(add, `activity:${ACT_1}`);
    await user.selectOptions(screen.getByTestId("home-hero-item-add"), "graduation_snap");
    await user.selectOptions(
      screen.getByTestId("home-hero-item-add"),
      `exhibition:${EXH_2}`,
    );
    // 이미 고른 것은 추가 목록에서 빠진다(졸업스냅은 한 번만, 다 고른 활동은 묶음째).
    expect(
      Array.from(
        screen.getByTestId("home-hero-item-add").querySelectorAll("optgroup"),
      ).map((group) => group.label),
    ).toEqual(["전시"]);
    expect(itemTexts()).toEqual([
      "1활동가을 출사 · 2026.10.03",
      "2졸업스냅졸업스냅 프로젝트",
      "3전시2026 정기 사진전 · 2026.11.01",
    ]);

    await user.click(screen.getByRole("button", { name: "2026 정기 사진전 위로" }));
    expect(screen.getByTestId("home-hero-item-1-kind")).toHaveTextContent("전시");
    await user.click(screen.getByTestId("home-hero-save"));

    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
        homeHeroItems: [
          { type: "activity", id: ACT_1 },
          { type: "exhibition", id: EXH_2 },
          { type: "graduation_snap" },
        ],
      }),
    );
    expect(
      await screen.findByText("홈 첫 화면 설정을 저장했습니다."),
    ).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalled();
  });

  it("저장된 직접 고르기 목록으로 시작하고, 다 빼면 저장하지 않는다", async () => {
    const user = userEvent.setup();
    renderForm({
      initialType: "custom",
      initialItems: [{ type: "graduation_snap" }, { type: "exhibition", id: EXH_1 }],
    });

    expect(screen.getByTestId("home-hero-type-custom")).toBeChecked();
    expect(screen.queryByTestId("home-hero-legacy-notice")).not.toBeInTheDocument();
    expect(itemTexts()).toEqual([
      "1졸업스냅졸업스냅 프로젝트",
      "2전시2025 정기 사진전 · 2025.11.01",
    ]);
    await user.click(screen.getByRole("button", { name: "졸업스냅 프로젝트 빼기" }));
    await user.click(screen.getByRole("button", { name: "2025 정기 사진전 빼기" }));
    expect(screen.queryByTestId("home-hero-item-0")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("home-hero-save"));

    expect(
      await screen.findByText("홈 히어로로 보여 줄 것을 하나 이상 골라야 합니다."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();
  });

  it.each([
    [
      "여러 전시",
      { initialType: "exhibition", initialExhibitionIds: [EXH_2, EXH_1] },
      [
        { type: "exhibition", id: EXH_2 },
        { type: "exhibition", id: EXH_1 },
      ],
    ],
    [
      "활동 하나",
      { initialType: "activity", initialTargetId: ACT_1 },
      [{ type: "activity", id: ACT_1 }],
    ],
    ["졸업스냅", { initialType: "graduation_snap" }, [{ type: "graduation_snap" }]],
  ] as const)(
    "옛 종류(%s)로 저장된 설정은 직접 고르기 목록으로 미리 채우고, 저장하면 custom 으로 저장한다",
    async (_label, props, savedItems) => {
      const user = userEvent.setup();
      renderForm(props);

      expect(screen.getByTestId("home-hero-type-custom")).toBeChecked();
      expect(screen.getByTestId("home-hero-legacy-notice")).toBeInTheDocument();
      expect(screen.getAllByTestId(/^home-hero-item-\d+$/)).toHaveLength(
        savedItems.length,
      );
      await user.click(screen.getByTestId("home-hero-save"));

      await waitFor(() =>
        expect(updateSiteSettingsMock).toHaveBeenCalledWith({
          homeHeroType: "custom",
          homeHeroTargetId: null,
          homeHeroExhibitionIds: [],
          homeHeroItems: savedItems,
        }),
      );
    },
  );

  it("최근 전시(자동)로 바꾸면 목록 없이 보낸다", async () => {
    const user = userEvent.setup();
    renderForm({ initialType: "exhibition", initialExhibitionIds: [EXH_2] });

    await user.click(screen.getByTestId("home-hero-type-latest-exhibition"));
    expect(screen.queryByTestId("home-hero-items")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("home-hero-save"));

    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "latest_exhibition",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
        homeHeroItems: [],
      }),
    );
  });

  it("저장된 전시·활동이 목록에 없으면 알려 주고 빼야 저장한다", async () => {
    const user = userEvent.setup();
    renderForm({
      initialType: "custom",
      initialItems: [
        { type: "exhibition", id: EXH_2 },
        { type: "activity", id: ACT_DELETED },
        { type: "exhibition", id: EXH_DELETED },
      ],
    });

    expect(screen.getAllByTestId("home-hero-item-missing")).toHaveLength(2);
    expect(screen.getByTestId("home-hero-item-1")).toHaveTextContent(
      "목록에서 찾지 못한 활동입니다",
    );
    await user.click(screen.getByTestId("home-hero-save"));
    expect(
      await screen.findByText("목록에서 찾지 못한 항목을 빼 주세요."),
    ).toBeInTheDocument();
    expect(updateSiteSettingsMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "3번째 전시 빼기" }));
    await user.click(screen.getByRole("button", { name: "2번째 활동 빼기" }));
    await user.click(screen.getByTestId("home-hero-save"));
    await waitFor(() =>
      expect(updateSiteSettingsMock).toHaveBeenCalledWith({
        homeHeroType: "custom",
        homeHeroTargetId: null,
        homeHeroExhibitionIds: [],
        homeHeroItems: [{ type: "exhibition", id: EXH_2 }],
      }),
    );
  });

  it("옛 활동이 지워졌으면 그 줄을 찾지 못한 항목으로 보여 준다", () => {
    renderForm({ initialType: "activity", initialTargetId: ACT_DELETED });

    expect(screen.getByTestId("home-hero-item-missing")).toHaveTextContent(
      "목록에서 찾지 못한 활동입니다",
    );
  });

  it("10개까지만 고를 수 있다", () => {
    const many: HomeHeroTargetOption[] = Array.from({ length: 11 }, (_, index) => ({
      id: `6f1c2d3e-0000-4000-8000-${String(index).padStart(12, "0")}`,
      title: `전시 ${index}`,
      dateLabel: "2026.01.01",
    }));
    renderForm({
      initialType: "custom",
      initialItems: [
        { type: "graduation_snap" },
        ...many
          .slice(0, 9)
          .map((option) => ({ type: "exhibition" as const, id: option.id })),
      ],
      exhibitions: many,
    });

    expect(screen.getByTestId("home-hero-item-add")).toBeDisabled();
    expect(screen.getByTestId("home-hero-item-9")).toBeInTheDocument();
  });
});
