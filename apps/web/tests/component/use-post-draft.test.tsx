import { Activity, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PostDraft } from "@/features/dashboard/model/post-draft";

const store = vi.hoisted(() => ({
  loadPostDraft: vi.fn(),
  savePostDraft: vi.fn(),
  deletePostDraft: vi.fn(),
}));
vi.mock("@/features/dashboard/client/post-draft-store", () => store);

import { usePostDraft } from "@/features/dashboard/client/use-post-draft";
import { readUploadFileFingerprint } from "@/features/media/client/image-upload-state";
import {
  toSortedDetailImageItems,
  useDetailImageField,
} from "@/features/media/client/use-detail-image-field";
import { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";

type Post = {
  id: string;
  title: string;
  updatedAt: number;
  detailImages: { id: string; imageUrl: string; sortOrder: number }[];
};

const image = (id: string, sortOrder: number) => ({
  id,
  imageUrl: `https://cdn.example.com/${id}.jpg`,
  sortOrder,
});
const post: Post = {
  id: "post-1",
  title: "서버 제목",
  updatedAt: 100,
  detailImages: [image("img-1", 0), image("img-2", 1)],
};
const EDIT_KEY = "user-1:activity:edit:post-1";
const CREATE_KEY = "user-1:activity:create:gen-1";

function Form({ post = null }: { post?: Post | null }) {
  const initialFields = { title: post?.title ?? "" };
  const [fields, setFields] = useState(initialFields);
  const cover = useSelectedImageFile();
  const detailImages = useDetailImageField(() =>
    toSortedDetailImageItems(post?.detailImages ?? []),
  );
  const { selectedFile, fileInputRef, selectFile } = cover;
  const { items, inputRef, onFilesChange, remove, deletedImageIds } = detailImages;
  const draft = usePostDraft({
    kind: "activity",
    userId: "user-1",
    generationId: "gen-1",
    post,
    initialFields,
    fields,
    setFields,
    cover,
    detailImages,
  });

  return (
    <>
      <input
        aria-label="제목"
        value={fields.title}
        onChange={(event) => setFields({ title: event.target.value })}
      />
      <input aria-label="대표" type="file" ref={fileInputRef} onChange={selectFile} />
      <input aria-label="세부" type="file" ref={inputRef} onChange={onFilesChange} />
      <button type="button" onClick={() => remove("img-1")}>
        첫 사진 삭제
      </button>
      <output aria-label="대표 이름">{selectedFile?.name ?? "없음"}</output>
      <output aria-label="세부 목록">
        {items.map((item) => item.file?.name ?? item.id).join(",")}
      </output>
      <output aria-label="삭제 목록">{deletedImageIds.join(",")}</output>
      <output aria-label="이전 내용">
        {draft.pending
          ? `${draft.pending.savedAt}${draft.pending.isOutdated ? " 수정됨" : ""}`
          : "없음"}
      </output>
      <output aria-label="저장 시각">{draft.savedAt ?? "없음"}</output>
      <output aria-label="저장 실패">{draft.isFailed ? "실패" : "정상"}</output>
      <button type="button" onClick={draft.restore}>
        이어서 쓰기
      </button>
      <button type="button" onClick={draft.discard}>
        버리기
      </button>
      <button type="button" onClick={draft.finish}>
        올리기 성공
      </button>
    </>
  );
}

const text = (label: string) => screen.getByLabelText(label).textContent;
const title = () => screen.getByLabelText<HTMLInputElement>("제목").value;
const type = (value: string) =>
  fireEvent.change(screen.getByLabelText("제목"), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByText(name));
const pick = (label: string, file: File) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const lastSaved = () => {
  const [key, draft, photos] = store.savePostDraft.mock.lastCall as [
    string,
    PostDraft,
    Map<string, File>,
  ];
  return { key, draft, photos };
};

const storedDraft = (patch: Partial<PostDraft> = {}): PostDraft => ({
  savedAt: 5,
  baseUpdatedAt: null,
  fields: { title: "쓰던 제목" },
  coverPhotoId: null,
  detailImages: [],
  deletedImageIds: [],
  ...patch,
});

describe("usePostDraft", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    let nextUrl = 0;
    URL.createObjectURL = () => `blob:${(nextUrl += 1)}`;
    URL.revokeObjectURL = () => {};
    store.loadPostDraft
      .mockReset()
      .mockResolvedValue({ draft: undefined, photos: new Map() });
    store.savePostDraft.mockReset().mockResolvedValue(undefined);
    store.deletePostDraft.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("바꾸기 전에는 저장하지 않고, 입력이 멈춘 지 0.5초 뒤에 한 번 저장한다", async () => {
    render(<Form />);
    await wait(5_000);
    expect(store.savePostDraft).not.toHaveBeenCalled();

    type("새");
    await wait(400);
    type("새 글");
    await wait(400);
    expect(store.savePostDraft).not.toHaveBeenCalled();
    await wait(200);

    expect(store.savePostDraft).toHaveBeenCalledTimes(1);
    expect(lastSaved().key).toBe(CREATE_KEY);
    expect(lastSaved().draft).toMatchObject({
      fields: { title: "새 글" },
      baseUpdatedAt: null,
    });
    expect(text("저장 시각")).toBe(String(lastSaved().draft.savedAt));

    await wait(5_000);
    expect(store.savePostDraft).toHaveBeenCalledTimes(1);
  });

  it("처음 값으로 되돌리면 임시 저장을 지운다", async () => {
    render(<Form post={post} />);
    await settle();
    type("고침");
    await wait(1_000);
    type(post.title);
    await wait(1_000);

    expect(store.savePostDraft).toHaveBeenCalledTimes(1);
    expect(store.deletePostDraft).toHaveBeenCalledExactlyOnceWith(EDIT_KEY);
    expect(text("저장 시각")).toBe("없음");
  });

  it("고른 사진과 삭제 표시를 글과 함께 넘긴다", async () => {
    render(<Form post={post} />);
    await settle();
    const coverFile = new File(["c"], "cover.png");
    const detailFile = new File(["d"], "detail.png");
    pick("대표", coverFile);
    pick("세부", detailFile);
    click("첫 사진 삭제");
    await wait(1_000);

    const { key, draft, photos } = lastSaved();
    expect(key).toBe(EDIT_KEY);
    expect(draft).toMatchObject({
      baseUpdatedAt: 100,
      coverPhotoId: readUploadFileFingerprint(coverFile),
      detailImages: [
        { source: "existing", id: "img-2" },
        { source: "new", photoId: readUploadFileFingerprint(detailFile) },
      ],
      deletedImageIds: ["img-1"],
    });
    expect([...photos.values()]).toEqual([coverFile, detailFile]);
  });

  it("탭이 숨겨지거나 화면을 떠나면 기다리지 않고 저장한다", async () => {
    const { unmount } = render(<Form />);
    await settle();
    type("탭 숨김");
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(lastSaved().draft.fields).toEqual({ title: "탭 숨김" });
    await wait(1_000);
    expect(store.savePostDraft).toHaveBeenCalledTimes(1);

    type("떠남");
    unmount();
    expect(store.savePostDraft).toHaveBeenCalledTimes(2);
    expect(lastSaved().draft.fields).toEqual({ title: "떠남" });
  });

  it("이전 내용이 있으면 고르기 전까지 저장하지 않는다", async () => {
    store.loadPostDraft.mockResolvedValue({ draft: storedDraft(), photos: new Map() });
    const { unmount } = render(<Form />);
    // 읽기가 끝나기 전에 친 글자가 이전 내용을 덮으면 안 된다.
    type("먼저 친 글자");
    await settle();
    expect(text("이전 내용")).toBe("5");
    await wait(5_000);
    unmount();

    expect(store.savePostDraft).not.toHaveBeenCalled();
    expect(store.deletePostDraft).not.toHaveBeenCalled();
  });

  it("버리면 지우고, 그 뒤의 입력은 다시 저장한다", async () => {
    store.loadPostDraft.mockResolvedValue({ draft: storedDraft(), photos: new Map() });
    render(<Form />);
    await settle();
    click("버리기");

    expect(store.deletePostDraft).toHaveBeenCalledExactlyOnceWith(CREATE_KEY);
    expect(text("이전 내용")).toBe("없음");
    expect(title()).toBe("");

    type("새로 씀");
    await wait(1_000);
    expect(lastSaved().draft.fields).toEqual({ title: "새로 씀" });
  });

  it("이어서 쓰면 글과 사진을 되돌리고, 그 뒤에 고친 글이면 알리고 사진을 맞춘다", async () => {
    const coverFile = new File(["c"], "cover.png");
    const detailFile = new File(["d"], "detail.png");
    store.loadPostDraft.mockResolvedValue({
      draft: storedDraft({
        baseUpdatedAt: 99,
        coverPhotoId: "cover",
        detailImages: [
          { source: "new", photoId: "detail" },
          { source: "existing", id: "gone" },
        ],
        deletedImageIds: ["img-1"],
      }),
      photos: new Map([
        ["cover", coverFile],
        ["detail", detailFile],
      ]),
    });
    render(<Form post={post} />);
    await settle();
    expect(text("이전 내용")).toBe("5 수정됨");

    click("이어서 쓰기");
    expect(title()).toBe("쓰던 제목");
    expect(text("대표 이름")).toBe("cover.png");
    expect(text("세부 목록")).toBe("detail.png,img-2");
    expect(text("삭제 목록")).toBe("img-1");
    expect(text("이전 내용")).toBe("없음");

    // 알림을 보고 이어 쓴 것이므로 다음에는 지금 글을 기준으로 견준다.
    await wait(1_000);
    expect(lastSaved().draft.baseUpdatedAt).toBe(100);
  });

  it("고르기를 기다리는 사이 글이 바뀌어도 알리고, 이어 쓰면 바뀐 글을 기준으로 삼는다", async () => {
    store.loadPostDraft.mockResolvedValue({
      draft: storedDraft({
        baseUpdatedAt: 100,
        detailImages: [{ source: "existing", id: "img-1" }],
        deletedImageIds: ["img-2"],
      }),
      photos: new Map(),
    });
    const { rerender } = render(<Form post={post} />);
    await settle();
    expect(text("이전 내용")).toBe("5");

    rerender(
      <Form
        post={{
          ...post,
          updatedAt: 150,
          detailImages: [image("img-1", 0), image("img-3", 1)],
        }}
      />,
    );
    expect(text("이전 내용")).toBe("5 수정됨");
    click("이어서 쓰기");
    expect(text("세부 목록")).toBe("img-1,img-3");
    await wait(1_000);
    expect(lastSaved().draft.baseUpdatedAt).toBe(150);
  });

  it("글을 올리면 지우고, 올린 내용을 다시 저장하지 않는다", async () => {
    const { unmount } = render(<Form />);
    await settle();
    type("올린 글");
    click("올리기 성공");
    await wait(5_000);
    unmount();

    expect(store.deletePostDraft).toHaveBeenCalledExactlyOnceWith(CREATE_KEY);
    expect(store.savePostDraft).not.toHaveBeenCalled();
  });

  it("보관됐다 다시 보여도 자기가 쓰던 내용을 묻지 않고 이어서 저장한다", async () => {
    const screenIn = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Form />
      </Activity>
    );
    const { rerender } = render(screenIn("visible"));
    await settle();
    type("쓰던 글");
    rerender(screenIn("hidden"));
    expect(store.savePostDraft).toHaveBeenCalledTimes(1);
    store.loadPostDraft.mockResolvedValue({
      draft: lastSaved().draft,
      photos: new Map(),
    });

    rerender(screenIn("visible"));
    await wait(5_000);
    expect(text("이전 내용")).toBe("없음");
    expect(title()).toBe("쓰던 글");
    expect(store.savePostDraft).toHaveBeenCalledTimes(1);

    type("더 쓴 글");
    await wait(1_000);
    expect(lastSaved().draft.fields).toEqual({ title: "더 쓴 글" });
  });

  it("글을 올린 뒤 같은 화면으로 돌아오면 새 폼으로 시작하고 자동 저장도 다시 한다", async () => {
    const screenIn = (mode: "visible" | "hidden", current: Post) => (
      <Activity mode={mode}>
        <Form post={current} />
      </Activity>
    );
    const { rerender } = render(screenIn("visible", post));
    await settle();
    type("올린 제목");
    pick("대표", new File(["c"], "cover.png"));
    click("첫 사진 삭제");
    click("올리기 성공");
    rerender(screenIn("hidden", post));

    const updated: Post = {
      ...post,
      title: "올린 제목",
      updatedAt: 200,
      detailImages: [image("img-2", 0)],
    };
    rerender(screenIn("visible", updated));
    await wait(5_000);
    expect(title()).toBe("올린 제목");
    expect(text("대표 이름")).toBe("없음");
    expect(text("세부 목록")).toBe("img-2");
    expect(text("삭제 목록")).toBe("");
    expect(store.savePostDraft).not.toHaveBeenCalled();

    type("또 고침");
    await wait(1_000);
    expect(lastSaved().draft).toMatchObject({
      fields: { title: "또 고침" },
      baseUpdatedAt: 200,
    });
  });

  it("보관된 사이 글이 바뀌면, 쓰던 내용이 있으면 알리고 없으면 바뀐 글을 보인다", async () => {
    const screenIn = (mode: "visible" | "hidden", current: Post) => (
      <Activity mode={mode}>
        <Form post={current} />
      </Activity>
    );
    const updated: Post = {
      ...post,
      title: "남이 고친 제목",
      updatedAt: 200,
      detailImages: [image("img-2", 0), image("img-3", 1)],
    };
    const { rerender } = render(screenIn("visible", post));
    await settle();
    rerender(screenIn("hidden", post));
    rerender(screenIn("visible", updated));
    await settle();
    expect(title()).toBe("남이 고친 제목");
    expect(text("세부 목록")).toBe("img-2,img-3");
    expect(text("이전 내용")).toBe("없음");

    type("내가 고친 제목");
    pick("대표", new File(["c"], "cover.png"));
    rerender(screenIn("hidden", updated));
    rerender(screenIn("visible", { ...updated, title: "또 고친 제목", updatedAt: 300 }));
    await settle();
    expect(text("이전 내용")).toContain("수정됨");
    expect(title()).toBe("또 고친 제목");
    expect(text("대표 이름")).toBe("없음");

    click("이어서 쓰기");
    expect(title()).toBe("내가 고친 제목");
    expect(text("대표 이름")).toBe("cover.png");
    await wait(1_000);
    expect(lastSaved().draft.baseUpdatedAt).toBe(300);
  });

  it.each([
    [
      "이어서 쓸지 고르기 전에",
      () =>
        store.loadPostDraft.mockResolvedValue({
          draft: storedDraft({ baseUpdatedAt: 100 }),
          photos: new Map(),
        }),
    ],
    [
      "저장소를 읽지 못한 채",
      () => store.loadPostDraft.mockRejectedValue(new Error("막힘")),
    ],
  ])(
    "%s 다녀온 사이 글이 바뀌어도 알리고, 버리면 바뀐 글로 시작한다",
    async (_, arrange) => {
      arrange();
      const screenIn = (mode: "visible" | "hidden", current: Post) => (
        <Activity mode={mode}>
          <Form post={current} />
        </Activity>
      );
      const { rerender } = render(screenIn("visible", post));
      await settle();
      type("내가 고친 제목");
      rerender(screenIn("hidden", post));
      rerender(screenIn("visible", { ...post, title: "남이 고친 제목", updatedAt: 200 }));
      await settle();
      expect(text("이전 내용")).toContain("수정됨");

      click("버리기");
      expect(title()).toBe("남이 고친 제목");
    },
  );

  it("읽지 못한 폼은 다녀와도 다시 읽지 않아, 그사이 쓴 글이 옛 내용으로 바뀌지 않는다", async () => {
    store.loadPostDraft.mockRejectedValueOnce(new Error("막힘"));
    const screenIn = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <Form />
      </Activity>
    );
    const { rerender } = render(screenIn("visible"));
    await settle();
    type("저장되지 않은 긴 글");
    store.loadPostDraft.mockResolvedValue({ draft: storedDraft(), photos: new Map() });
    rerender(screenIn("hidden"));
    rerender(screenIn("visible"));
    await settle();

    expect(text("이전 내용")).toBe("없음");
    expect(title()).toBe("저장되지 않은 긴 글");
  });

  it("읽지 못하면 알리고, 못 본 이전 내용을 덮지 않도록 저장하지 않는다", async () => {
    store.loadPostDraft.mockRejectedValue(new Error("막힘"));
    render(<Form />);
    await settle();
    expect(text("저장 실패")).toBe("실패");

    type("계속 씀");
    await wait(5_000);
    expect(title()).toBe("계속 씀");
    expect(store.savePostDraft).not.toHaveBeenCalled();
  });

  it("저장을 거절당하면 알리고, 다음에 저장되면 알림을 거둔다", async () => {
    store.savePostDraft.mockRejectedValueOnce(new Error("용량 부족"));
    render(<Form />);
    await settle();
    type("하나");
    await wait(1_000);
    expect(text("저장 실패")).toBe("실패");
    await wait(5_000);
    expect(store.savePostDraft).toHaveBeenCalledTimes(1);

    type("하나 둘");
    await wait(1_000);
    expect(text("저장 실패")).toBe("정상");
  });
});
