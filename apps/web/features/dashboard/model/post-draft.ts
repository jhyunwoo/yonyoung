import { isRecord } from "@/shared/http/http";

/** 폼의 글 칸. 전시에만 장소가 있어 칸 이름은 폼이 정한다. */
export type PostDraftFields = Record<string, string>;

export type PostDraftDetailImage =
  { source: "existing"; id: string } | { source: "new"; photoId: string };

/** 브라우저에 남기는 글. 사진 파일은 따로 두고 여기에는 id만 적는다. */
export type PostDraft<Fields extends PostDraftFields = PostDraftFields> = {
  savedAt: number;
  /** 임시 저장할 때 본 글의 수정 시각. 작성 화면이면 null. */
  baseUpdatedAt: number | null;
  fields: Fields;
  coverPhotoId: string | null;
  detailImages: PostDraftDetailImage[];
  deletedImageIds: string[];
};

export type PostDraftKind = "activity" | "exhibition";

export const createPostDraftKey = (input: {
  userId: string;
  kind: PostDraftKind;
  generationId: string;
  /** 작성 화면이면 null. */
  postId: string | null;
}): string =>
  [
    input.userId,
    input.kind,
    ...(input.postId === null ? ["create", input.generationId] : ["edit", input.postId]),
  ].join(":");

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isDetailImage = (value: unknown): value is PostDraftDetailImage =>
  isRecord(value) &&
  (value.source === "existing"
    ? typeof value.id === "string"
    : value.source === "new" && typeof value.photoId === "string");

/** 예전 버전이 남긴 것처럼 모양이 다르면 없는 것으로 본다. */
export const parsePostDraft = (
  value: unknown,
  fieldNames: readonly string[],
): PostDraft | null => {
  if (!isRecord(value) || !isRecord(value.fields)) {
    return null;
  }

  const { fields } = value;
  const isValid =
    typeof value.savedAt === "number" &&
    (value.baseUpdatedAt === null || typeof value.baseUpdatedAt === "number") &&
    fieldNames.every((name) => typeof fields[name] === "string") &&
    (value.coverPhotoId === null || typeof value.coverPhotoId === "string") &&
    Array.isArray(value.detailImages) &&
    value.detailImages.every(isDetailImage) &&
    isStringArray(value.deletedImageIds);

  return isValid ? (value as PostDraft) : null;
};

/**
 * 임시 저장한 세부 사진 목록을 지금 서버에 있는 사진에 맞춘다. 그사이 서버에서 지워진 사진은 빼고,
 * 임시 저장이 모르는 사진은 뒤에 붙인다. 그냥 두면 저장할 때 남이 올린 사진의 순서가 뒤섞인다.
 */
export const mergeDraftDetailImages = (
  draft: Pick<PostDraft, "detailImages" | "deletedImageIds">,
  serverImageIds: readonly string[],
): Pick<PostDraft, "detailImages" | "deletedImageIds"> => {
  const knownIds = new Set([
    ...draft.detailImages.flatMap((image) =>
      image.source === "existing" ? [image.id] : [],
    ),
    ...draft.deletedImageIds,
  ]);

  return {
    detailImages: [
      ...draft.detailImages.filter(
        (image) => image.source === "new" || serverImageIds.includes(image.id),
      ),
      ...serverImageIds
        .filter((id) => !knownIds.has(id))
        .map((id) => ({ source: "existing" as const, id })),
    ],
    deletedImageIds: draft.deletedImageIds.filter((id) => serverImageIds.includes(id)),
  };
};
