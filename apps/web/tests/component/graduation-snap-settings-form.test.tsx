import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import {
  DEFAULT_GRADUATION_SNAP,
  type ApiGraduationSnap,
} from "@yonyoung/contracts/graduation-snap";
import { ToastProvider } from "@/app/(dashboard)/_components/ui/toast-provider";
import { renderWithDashboardProviders } from "@/tests/setup/dashboard-providers";

const refreshMock = vi.hoisted(() => vi.fn());
const updateGraduationSnapMock = vi.hoisted(() => vi.fn());
const listAuditLogsMock = vi.hoisted(() => vi.fn());
const uploadWithPresignMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

vi.mock("@/features/dashboard/api/admin-api/resources", () => ({
  adminResourceApi: {
    updateGraduationSnap: updateGraduationSnapMock,
    listAuditLogs: listAuditLogsMock,
  },
}));

vi.mock("@/features/dashboard/api/admin-api/upload", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  uploadWithPresign: uploadWithPresignMock,
}));

vi.mock("@/features/media/images/read-image-dimensions", () => ({
  readImageDimensions: vi.fn(async () => ({ width: 800, height: 1000 })),
}));

// Tiptap 대신 값을 그대로 고칠 수 있는 textarea 로 바꾼다.
vi.mock("@/app/(dashboard)/_components/lazy-rich-text-editor", () => ({
  default: ({
    value,
    onChange,
    disabled,
  }: {
    value: string;
    onChange: (html: string) => void;
    disabled?: boolean;
  }) => (
    <textarea
      aria-label="안내 본문"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
    />
  ),
}));

import GraduationSnapSettingsForm from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-settings-form";

const EXISTING_IMAGE = {
  imageUrl: "https://storage.yonyoung.moveto.kr/graduation-snap/a.jpg",
  width: 1200,
  height: 1600,
};
const LEGACY_IMAGE = {
  imageUrl: "https://storage.yonyoung.moveto.kr/graduation-snap/b.heic",
  width: null,
  height: null,
};

const snap: ApiGraduationSnap = {
  ...DEFAULT_GRADUATION_SNAP,
  portfolioImages: [EXISTING_IMAGE, LEGACY_IMAGE],
};

const renderForm = (initialSnap: ApiGraduationSnap = snap) =>
  renderWithDashboardProviders(<GraduationSnapSettingsForm initialSnap={initialSnap} />);

const lastSavedInput = () =>
  updateGraduationSnapMock.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe("GraduationSnapSettingsForm", () => {
  beforeEach(() => {
    refreshMock.mockReset();
    updateGraduationSnapMock.mockReset();
    // 실제 API처럼 저장할 때마다 버전을 하나 올려 돌려준다.
    updateGraduationSnapMock.mockImplementation(
      async ({ expectedVersion, ...input }: { expectedVersion: number }) => ({
        ...snap,
        ...input,
        version: expectedVersion + 1,
      }),
    );
    listAuditLogsMock.mockReset();
    listAuditLogsMock.mockResolvedValue([]);
    uploadWithPresignMock.mockReset();
    uploadWithPresignMock.mockImplementation(
      async ({ file }: { file: File }) =>
        `https://storage.yonyoung.moveto.kr/uploads/${file.name}`,
    );
    URL.createObjectURL = () => "blob:preview";
    URL.revokeObjectURL = () => {};
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("하이드레이션 전에는 입력과 저장을 막는다", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(
      <ToastProvider>
        <GraduationSnapSettingsForm initialSnap={snap} />
      </ToastProvider>,
    );

    const inputs = container.querySelectorAll("input, textarea");
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      expect(input).toBeDisabled();
    }
    expect(
      container.querySelector('[data-testid="graduation-snap-save"]'),
    ).toBeDisabled();
  });

  it("서버가 내려 준 내용으로 모든 구역을 채운다", () => {
    renderForm();

    expect(screen.getByLabelText("페이지 제목")).toHaveValue(
      DEFAULT_GRADUATION_SNAP.title,
    );
    expect(screen.getByLabelText("신청 버튼 문구")).toHaveValue(
      DEFAULT_GRADUATION_SNAP.applyButtonLabel,
    );
    expect(screen.getByLabelText("신청 링크")).toHaveValue(
      DEFAULT_GRADUATION_SNAP.applyUrl,
    );
    const packages = screen.getByTestId("graduation-snap-packages-editor");
    expect(within(packages).getAllByLabelText("이름")).toHaveLength(2);
    expect(within(packages).getAllByLabelText("가격")[1]).toHaveValue("80,000원");
    expect(
      within(screen.getByTestId("graduation-snap-steps-editor")).getAllByLabelText(
        "제목",
      ),
    ).toHaveLength(4);
    expect(screen.getAllByLabelText("안내 본문")).toHaveLength(
      DEFAULT_GRADUATION_SNAP.notices.length,
    );
    expect(screen.getAllByAltText(/포트폴리오 사진 \d/)).toHaveLength(2);
    expect(screen.getByTestId("graduation-snap-public-link")).toHaveAttribute(
      "href",
      "/about/graduation-snap",
    );
  });

  it("필수 칸이 비어 있으면 저장하지 않고 어느 칸인지 알려 준다", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.clear(screen.getByLabelText("페이지 제목"));
    await user.click(screen.getByTestId("graduation-snap-save"));

    expect(
      await screen.findByText("페이지 제목을(를) 입력해 주세요."),
    ).toBeInTheDocument();
    expect(updateGraduationSnapMock).not.toHaveBeenCalled();
  });

  it("목록을 고치고 저장하면 모든 항목을 한 번에 보낸다", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.clear(screen.getByLabelText("신청 버튼 문구"));
    await user.type(screen.getByLabelText("신청 버튼 문구"), "  지금 신청  ");
    // 패키지 1 을 지우고, 단계 2 를 맨 위로 올린다
    await user.click(screen.getByTestId("graduation-snap-package-1-remove"));
    await user.click(screen.getByTestId("graduation-snap-step-2-up"));
    await user.click(screen.getByTestId("graduation-snap-save"));

    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(1));
    const input = lastSavedInput();
    expect(input.applyButtonLabel).toBe("지금 신청");
    expect(input.packages).toEqual([
      {
        ...DEFAULT_GRADUATION_SNAP.packages[1],
        badge: DEFAULT_GRADUATION_SNAP.packages[1]?.badge ?? null,
      },
    ]);
    expect(input.deliverySteps).toEqual([
      DEFAULT_GRADUATION_SNAP.deliverySteps[1],
      DEFAULT_GRADUATION_SNAP.deliverySteps[0],
      ...DEFAULT_GRADUATION_SNAP.deliverySteps.slice(2),
    ]);
    // 웹 폼은 모든 항목과 읽은 버전을 보낸다. 사진은 저장된 크기를 그대로 돌려보낸다.
    expect(Object.keys(input).sort()).toEqual(
      [
        ...Object.keys(DEFAULT_GRADUATION_SNAP).filter((key) => key !== "version"),
        "expectedVersion",
      ].sort(),
    );
    expect(input.posterImage).toBeNull();
    expect(input.portfolioImages).toEqual([EXISTING_IMAGE, LEGACY_IMAGE]);
    expect(uploadWithPresignMock).not.toHaveBeenCalled();

    expect(await screen.findByText("졸업스냅 내용을 저장했습니다")).toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalled();
    await waitFor(() => expect(listAuditLogsMock).toHaveBeenCalledTimes(2));
    expect(listAuditLogsMock).toHaveBeenCalledWith("graduation_snap", "default", 20);
  });

  it("빈 안내 카드를 추가하면 본문을 채우라고 막는다", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByTestId("graduation-snap-notice-add"));
    const count = DEFAULT_GRADUATION_SNAP.notices.length + 1;
    await user.type(
      within(screen.getByTestId("graduation-snap-notices-editor")).getAllByLabelText(
        "제목",
      )[count - 1]!,
      "새 안내",
    );
    await user.click(screen.getByTestId("graduation-snap-save"));

    expect(
      await screen.findByText(`안내 카드 ${count} · 본문을(를) 입력해 주세요.`),
    ).toBeInTheDocument();
    expect(updateGraduationSnapMock).not.toHaveBeenCalled();
  });

  it("고른 포스터와 포트폴리오 사진을 크기와 함께 올려 저장한다", async () => {
    const user = userEvent.setup();
    renderForm();

    const posterInput = screen
      .getByTestId("graduation-snap-poster-cover-select")
      .parentElement!.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(posterInput, new File(["p"], "poster.jpg", { type: "image/jpeg" }));
    await user.upload(
      screen.getByTestId("graduation-snap-portfolio-input"),
      new File(["n"], "new.jpg", { type: "image/jpeg" }),
    );
    // 기존 첫 사진을 지운다
    await user.click(screen.getAllByRole("button", { name: "이미지 삭제" })[0]!);
    await user.click(screen.getByTestId("graduation-snap-save"));

    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(1));
    const input = lastSavedInput();
    expect(input.posterImage).toEqual({
      imageUrl: "https://storage.yonyoung.moveto.kr/uploads/poster.jpg",
      width: 800,
      height: 1000,
    });
    expect(input.featureImage).toBeNull();
    expect(input.portfolioImages).toEqual([
      LEGACY_IMAGE,
      {
        imageUrl: "https://storage.yonyoung.moveto.kr/uploads/new.jpg",
        width: 800,
        height: 1000,
      },
    ]);
  });

  it("저장이 실패해도 이미 올린 사진은 다시 올리지 않는다", async () => {
    updateGraduationSnapMock.mockRejectedValueOnce(
      new Error("서버가 응답하지 않습니다."),
    );
    const user = userEvent.setup();
    renderForm();

    await user.upload(
      screen.getByTestId("graduation-snap-portfolio-input"),
      new File(["n"], "new.jpg", { type: "image/jpeg" }),
    );
    await user.click(screen.getByTestId("graduation-snap-save"));

    expect(await screen.findByText("서버가 응답하지 않습니다.")).toBeInTheDocument();
    expect(uploadWithPresignMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("graduation-snap-save"));

    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(2));
    expect(uploadWithPresignMock).toHaveBeenCalledTimes(1);
    expect(lastSavedInput().portfolioImages).toEqual([
      EXISTING_IMAGE,
      LEGACY_IMAGE,
      {
        imageUrl: "https://storage.yonyoung.moveto.kr/uploads/new.jpg",
        width: 800,
        height: 1000,
      },
    ]);
  });

  it("읽은 버전으로 저장하고, 다시 저장할 때는 방금 받은 버전을 보낸다", async () => {
    const user = userEvent.setup();
    renderForm({ ...snap, version: 4 });

    await user.click(screen.getByTestId("graduation-snap-save"));
    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(1));
    expect(lastSavedInput().expectedVersion).toBe(4);
    expect(await screen.findByText("졸업스냅 내용을 저장했습니다")).toBeInTheDocument();

    await user.click(screen.getByTestId("graduation-snap-save"));
    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(2));
    expect(lastSavedInput().expectedVersion).toBe(5);
  });

  it("고른 포스터를 선택 취소하면 저장된 포스터로 돌아가고 같은 파일을 다시 고를 수 있다", async () => {
    const user = userEvent.setup();
    renderForm({ ...snap, posterImage: EXISTING_IMAGE });

    const posterInput = screen
      .getByTestId("graduation-snap-poster-cover-select")
      .parentElement!.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["p"], "poster.jpg", { type: "image/jpeg" });
    await user.upload(posterInput, file);
    expect(screen.getByText("선택됨: poster.jpg")).toBeInTheDocument();

    await user.click(screen.getByTestId("graduation-snap-poster-cancel"));
    expect(screen.queryByText("선택됨: poster.jpg")).not.toBeInTheDocument();
    expect(screen.queryByTestId("graduation-snap-poster-cancel")).not.toBeInTheDocument();
    // 저장된 포스터와 그것을 지우는 버튼은 그대로다
    expect(screen.getByAltText("현재 포스터")).toBeInTheDocument();
    expect(screen.getByTestId("graduation-snap-poster-remove")).toBeInTheDocument();
    // input 을 비워 두어야 같은 파일을 다시 골라도 change 가 난다
    expect(posterInput.value).toBe("");
    expect(posterInput.files).toHaveLength(0);

    await user.upload(posterInput, file);
    expect(screen.getByText("선택됨: poster.jpg")).toBeInTheDocument();
    await user.click(screen.getByTestId("graduation-snap-poster-cancel"));
    await user.click(screen.getByTestId("graduation-snap-save"));

    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(1));
    expect(lastSavedInput().posterImage).toEqual(EXISTING_IMAGE);
    expect(uploadWithPresignMock).not.toHaveBeenCalled();
  });

  it("저장된 포스터가 없으면 고른 파일에는 선택 취소만 보인다", async () => {
    const user = userEvent.setup();
    renderForm();

    expect(screen.queryByTestId("graduation-snap-poster-cancel")).not.toBeInTheDocument();
    expect(screen.queryByTestId("graduation-snap-poster-remove")).not.toBeInTheDocument();

    const posterInput = screen
      .getByTestId("graduation-snap-poster-cover-select")
      .parentElement!.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(posterInput, new File(["p"], "poster.jpg", { type: "image/jpeg" }));

    expect(screen.getByTestId("graduation-snap-poster-cancel")).toBeInTheDocument();
    expect(screen.queryByTestId("graduation-snap-poster-remove")).not.toBeInTheDocument();
  });

  it("저장된 포스터를 비우면 null 로 보낸다", async () => {
    const user = userEvent.setup();
    renderForm({ ...snap, posterImage: EXISTING_IMAGE });

    expect(screen.getByAltText("현재 포스터")).toBeInTheDocument();
    await user.click(screen.getByTestId("graduation-snap-poster-remove"));
    expect(screen.queryByAltText("현재 포스터")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("graduation-snap-save"));

    await waitFor(() => expect(updateGraduationSnapMock).toHaveBeenCalledTimes(1));
    expect(lastSavedInput().posterImage).toBeNull();
  });
});
