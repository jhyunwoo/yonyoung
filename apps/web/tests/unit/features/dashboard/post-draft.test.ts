import { describe, expect, it } from "vitest";

import {
  createPostDraftKey,
  mergeDraftDetailImages,
  parsePostDraft,
  type PostDraft,
} from "@/features/dashboard/model/post-draft";

const draft: PostDraft = {
  savedAt: 1_000,
  baseUpdatedAt: 500,
  fields: { title: "제목", description: "<p>본문</p>" },
  coverPhotoId: "cover",
  detailImages: [
    { source: "existing", id: "img-1" },
    { source: "new", photoId: "photo-1" },
  ],
  deletedImageIds: ["img-2"],
};

describe("createPostDraftKey", () => {
  const input = { userId: "user-1", kind: "activity", generationId: "gen-1" } as const;

  it("사용자·종류·대상이 하나라도 다르면 키가 다르다", () => {
    const keys = [
      createPostDraftKey({ ...input, postId: null }),
      createPostDraftKey({ ...input, postId: "post-1" }),
      createPostDraftKey({ ...input, postId: "post-2" }),
      createPostDraftKey({ ...input, postId: "gen-1" }),
      createPostDraftKey({ ...input, postId: null, userId: "user-2" }),
      createPostDraftKey({ ...input, postId: null, kind: "exhibition" }),
      createPostDraftKey({ ...input, postId: null, generationId: "gen-2" }),
    ];

    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("parsePostDraft", () => {
  it("모양이 맞으면 그대로 돌려준다", () => {
    expect(parsePostDraft(draft, ["title", "description"])).toEqual(draft);
    expect(parsePostDraft({ ...draft, baseUpdatedAt: null }, ["title"])).not.toBeNull();
  });

  it.each([
    ["없음", undefined],
    ["객체가 아님", "draft"],
    ["저장 시각이 없음", { ...draft, savedAt: undefined }],
    ["수정 시각이 숫자가 아님", { ...draft, baseUpdatedAt: "500" }],
    ["글 칸이 문자열이 아님", { ...draft, fields: { title: 1, description: "" } }],
    ["폼에 있는 칸이 빠짐", { ...draft, fields: { title: "제목" } }],
    ["대표 사진 id가 이상함", { ...draft, coverPhotoId: 1 }],
    ["세부 사진 종류를 모름", { ...draft, detailImages: [{ source: "old", id: "a" }] }],
    ["새 사진에 사진 id가 없음", { ...draft, detailImages: [{ source: "new" }] }],
    ["삭제 표시가 배열이 아님", { ...draft, deletedImageIds: "img-2" }],
  ])("%s → 없는 것으로 본다", (_name, value) => {
    expect(parsePostDraft(value, ["title", "description"])).toBeNull();
  });
});

describe("mergeDraftDetailImages", () => {
  it("서버가 그대로면 임시 저장한 순서와 삭제 표시를 지킨다", () => {
    expect(
      mergeDraftDetailImages(
        {
          detailImages: [
            { source: "existing", id: "img-3" },
            { source: "new", photoId: "photo-1" },
            { source: "existing", id: "img-1" },
          ],
          deletedImageIds: ["img-2"],
        },
        ["img-1", "img-2", "img-3"],
      ),
    ).toEqual({
      detailImages: [
        { source: "existing", id: "img-3" },
        { source: "new", photoId: "photo-1" },
        { source: "existing", id: "img-1" },
      ],
      deletedImageIds: ["img-2"],
    });
  });

  it("서버에 없는 기존 사진은 빼고, 처음 보는 서버 사진은 뒤에 붙인다", () => {
    expect(
      mergeDraftDetailImages(
        {
          detailImages: [
            { source: "existing", id: "gone" },
            { source: "new", photoId: "photo-1" },
            { source: "existing", id: "img-1" },
          ],
          deletedImageIds: ["img-2", "gone-too"],
        },
        ["img-1", "img-2", "added-1", "added-2"],
      ),
    ).toEqual({
      detailImages: [
        { source: "new", photoId: "photo-1" },
        { source: "existing", id: "img-1" },
        { source: "existing", id: "added-1" },
        { source: "existing", id: "added-2" },
      ],
      deletedImageIds: ["img-2"],
    });
  });
});
