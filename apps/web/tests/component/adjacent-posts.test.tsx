import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import AdjacentPosts from "@/app/(home)/_components/adjacent-posts";

// 공개 목록과 같은 순서(최신이 앞).
const posts = [
  { id: "new", title: "11월 출사" },
  { id: "mid", title: "10월 출사" },
  { id: "old", title: "9월 출사" },
];

const renderFor = (currentId: string, items = posts) =>
  render(
    <AdjacentPosts
      posts={items}
      currentId={currentId}
      basePath="/archive/records"
      label="다른 활동 기록"
    />,
  );

describe("AdjacentPosts", () => {
  it("앞뒤 게시물의 제목으로 상세 페이지를 잇는다", () => {
    renderFor("mid");

    expect(screen.getByRole("navigation", { name: "다른 활동 기록" })).toBeVisible();
    expect(screen.getByRole("link", { name: "이전 9월 출사" })).toHaveAttribute(
      "href",
      "/archive/records/old",
    );
    expect(screen.getByRole("link", { name: "다음 11월 출사" })).toHaveAttribute(
      "href",
      "/archive/records/new",
    );
  });

  it("맨 앞과 맨 뒤에서는 있는 쪽만 보여 준다", () => {
    const { unmount } = renderFor("new");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "이전 10월 출사" })).toBeVisible();
    unmount();

    renderFor("old");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "다음 10월 출사" })).toBeVisible();
  });

  // 목록을 읽지 못하면 빈 배열이 온다. 엉뚱한 글을 잇지 않는다.
  it("이을 게시물이 없거나 목록에 현재 글이 없으면 아무것도 그리지 않는다", () => {
    for (const items of [[], [posts[1]], [posts[0], posts[2]]]) {
      const { container, unmount } = renderFor("mid", items);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});
