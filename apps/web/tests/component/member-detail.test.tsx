import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ApiUser } from "@yonyoung/contracts";
import { renderWithDashboardProviders as render } from "@/tests/setup/dashboard-providers";

const updateUserMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/dashboard/client/admin-api", () => ({
  adminResourceApi: { updateUser: updateUserMock },
}));
vi.mock("@/app/(dashboard)/_components/members/member-resource-history", () => ({
  PaginatedHistorySection: () => null,
}));
vi.mock("@/app/(dashboard)/_components/audit-history-panel", () => ({
  default: () => <div data-testid="audit-history" />,
}));

import SettingsMemberDetail from "@/app/(dashboard)/dashboard/settings/members/[memberId]/member-detail-client";
import GenerationMemberDetail from "@/app/(dashboard)/dashboard/[generationName]/members/[memberId]/member-detail-client";

const createUser = (id: string, role: string): ApiUser => ({
  id,
  name: "최부원",
  email: "member@example.com",
  image: null,
  showcaseImageUrls: [],
  familyName: "최",
  givenName: "부원",
  college: null,
  department: null,
  studentNumber: null,
  phoneNumber: null,
  collaborationAvailable: false,
  personalLink: null,
  role,
  generationId: null,
  generationIds: [],
  createdAt: 1,
  updatedAt: 1,
  updatedBy: null,
});

const manager = { id: "me", role: "manager" };

const renderSettingsDetail = (user: ApiUser, viewer = manager) =>
  render(
    <SettingsMemberDetail
      memberId={user.id}
      initialUser={user}
      generations={[]}
      generationNamesById={{}}
      viewer={viewer}
    />,
  );

const renderGenerationDetail = (user: ApiUser, viewer = manager) =>
  render(
    <GenerationMemberDetail
      generation={{ id: "g60", name: "60기", path: "/dashboard/60" }}
      initialSummary={user}
      initialFullUser={user}
      generationNamesById={{}}
      generations={[]}
      viewer={viewer}
    />,
  );

describe("멤버 상세의 수정 권한", () => {
  beforeEach(() => updateUserMock.mockReset());

  it("부장은 부원을 고칠 수 있고 부장까지의 역할만 고른다", () => {
    renderSettingsDetail(createUser("member", "regular_member"));
    fireEvent.click(screen.getByTestId("settings-member-detail-edit-toggle"));

    const roleSelect = screen.getByLabelText("역할");
    expect(
      within(roleSelect)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["부장", "신입회원", "준회원", "정회원", "미승인"]);
  });

  it("부장이 부원을 부장으로 올리면 더는 고칠 수 없다", async () => {
    updateUserMock.mockResolvedValue(createUser("member", "manager"));
    renderSettingsDetail(createUser("member", "regular_member"));
    fireEvent.click(screen.getByTestId("settings-member-detail-edit-toggle"));
    fireEvent.change(screen.getByLabelText("역할"), { target: { value: "manager" } });
    fireEvent.click(screen.getByTestId("member-edit-submit"));

    await waitFor(() => expect(screen.queryByTestId("member-edit-submit")).toBeNull());
    expect(updateUserMock).toHaveBeenCalledWith(
      "member",
      expect.objectContaining({ role: "manager" }),
    );
    expect(screen.queryByTestId("settings-member-detail-edit-toggle")).toBeNull();
  });

  it.each([
    ["다른 부장", createUser("other", "manager")],
    ["회장", createUser("leader", "president")],
    ["본인", createUser("me", "manager")],
  ])("부장에게 %s의 수정 버튼을 보이지 않는다", (_label, user) => {
    const settings = renderSettingsDetail(user);
    expect(screen.queryByTestId("settings-member-detail-edit-toggle")).toBeNull();
    settings.unmount();

    renderGenerationDetail(user);
    expect(screen.queryByTestId("generation-member-detail-edit-toggle")).toBeNull();
  });

  it("전체 멤버 상세에서도 변경 이력을 본다", () => {
    renderSettingsDetail(createUser("member", "regular_member"));
    expect(screen.getByTestId("audit-history")).toBeInTheDocument();
  });

  it("고칠 수 없는 멤버라도 부장 이상은 변경 이력을 본다", () => {
    const { unmount } = renderGenerationDetail(createUser("leader", "president"));
    expect(screen.getByTestId("audit-history")).toBeInTheDocument();
    unmount();

    renderGenerationDetail(createUser("me", "regular_member"), {
      id: "me",
      role: "regular_member",
    });
    expect(screen.queryByTestId("audit-history")).toBeNull();
  });
});
