import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getPublicActivityById, getPublicAttachments } = vi.hoisted(() => ({
  getPublicActivityById: vi.fn(),
  getPublicAttachments: vi.fn(async () => []),
}));

vi.mock("@/features/public/server/public-read-service", () => ({
  getPublicActivityById,
  getPublicAttachments,
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import RecordDetailPage from "@/app/(home)/archive/records/[id]/page";

type Content = (props: { params: Promise<{ id: string }> }) => Promise<ReactNode>;

const findContent = (node: ReactNode): ReactElement | null => {
  if (Array.isArray(node)) {
    return node.map(findContent).find(Boolean) ?? null;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) {
    return null;
  }
  return typeof node.type === "function" && node.type.name === "RecordDetailContent"
    ? node
    : findContent(node.props.children);
};

describe("활동 기록 상세 페이지", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 첨부 목록은 없는 활동에도 빈 배열로 성공해 며칠짜리 캐시 항목을 남긴다.
  it("없는 활동이면 첨부 목록을 읽지 않는다", async () => {
    getPublicActivityById.mockResolvedValue(null);
    const params = Promise.resolve({ id: "20000000-0000-4000-8000-000000000001" });
    const content = findContent(RecordDetailPage({ params }));

    await expect((content!.type as Content)({ params })).rejects.toThrow("NOT_FOUND");
    expect(getPublicAttachments).not.toHaveBeenCalled();
  });
});
