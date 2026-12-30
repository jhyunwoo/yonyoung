"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  deletePostDraft,
  loadPostDraft,
  savePostDraft,
} from "@/features/dashboard/client/post-draft-store";
import {
  createPostDraftKey,
  mergeDraftDetailImages,
  parsePostDraft,
  type PostDraft,
  type PostDraftFields,
  type PostDraftKind,
} from "@/features/dashboard/model/post-draft";
import {
  createNewUploadImageItem,
  readUploadFileFingerprint,
} from "@/features/media/client/image-upload-state";
import {
  type DetailImageField,
  toSortedDetailImageItems,
} from "@/features/media/client/use-detail-image-field";
import type { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";
import { useResetOnChange } from "@/shared/react/use-reset-on-change";

// Safari 는 새로고침하는 순간의 저장을 끝내 주지 않는다. 이 시간 안에 친 글만 잃으므로 짧게 둔다.
const AUTOSAVE_DELAY_MS = 500;

type UsePostDraftInput<Fields extends PostDraftFields> = {
  kind: PostDraftKind;
  userId: string;
  generationId: string;
  /** 수정하는 글의 지금 서버 값. 작성 화면이면 null. */
  post: {
    id: string;
    updatedAt: number;
    detailImages: ReadonlyArray<{ id: string; imageUrl: string; sortOrder: number }>;
  } | null;
  initialFields: Fields;
  fields: Fields;
  setFields: (fields: Fields) => void;
  cover: ReturnType<typeof useSelectedImageFile>;
  detailImages: DetailImageField;
};

/**
 * 활동·전시 폼의 내용을 이 브라우저에 자동으로 임시 저장하고, 다시 열면 이어 쓰게 한다.
 *
 * cacheComponents 가 떠난 화면을 상태째 보관했다가 다시 보일 때 effect 만 다시 돌린다. 그래서 이전
 * 내용은 한 번만 읽고(`isLoaded`), 글을 올렸거나 그사이 바뀐 글의 폼은 다시 보일 때 되돌린다.
 */
export const usePostDraft = <Fields extends PostDraftFields>({
  kind,
  userId,
  generationId,
  post,
  initialFields,
  fields,
  setFields,
  cover,
  detailImages,
}: UsePostDraftInput<Fields>) => {
  const draftKey = createPostDraftKey({
    kind,
    userId,
    generationId,
    postId: post?.id ?? null,
  });
  const updatedAt = post?.updatedAt ?? null;

  const photos = new Map<string, File>();
  const addPhoto = (file: File): string => {
    const photoId = readUploadFileFingerprint(file);
    photos.set(photoId, file);
    return photoId;
  };
  const content = {
    fields,
    coverPhotoId: cover.selectedFile ? addPhoto(cover.selectedFile) : null,
    detailImages: detailImages.items.map((item) =>
      item.file
        ? { source: "new" as const, photoId: addPhoto(item.file) }
        : { source: "existing" as const, id: item.id },
    ),
    deletedImageIds: detailImages.deletedImageIds,
  };
  const signature = JSON.stringify(content);

  const [isLoaded, setIsLoaded] = useState(false);
  const [found, setFound] = useState<{
    draft: PostDraft<Fields>;
    photos: Map<string, File>;
  } | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [isFailed, setIsFailed] = useState(false);
  /** 사용자가 바꿨는지 견줄 처음 내용과, 그 내용이 바탕으로 삼은 글의 수정 시각. */
  const [baseline, setBaseline] = useState({ signature, updatedAt });
  /** 저장소에 반영한 마지막 내용. 실패해도 적어 두어 같은 내용을 되풀이해 저장하지 않는다. */
  const [handledSignature, setHandledSignature] = useState<string | null>(signature);
  const [resetCount, setResetCount] = useState(0);
  const isSubmittedRef = useRef(false);

  useResetOnChange(resetCount, () => {
    setBaseline({ signature, updatedAt });
    setHandledSignature(signature);
  });

  const canSave = isLoaded && found === null;

  const flush = useEffectEvent(() => {
    // 올린 글을 임시 저장으로 되살리면 같은 글이 두 번 올라간다.
    if (!canSave || isSubmittedRef.current || signature === handledSignature) {
      return;
    }

    setHandledSignature(signature);
    const isChanged = signature !== baseline.signature;
    const now = Date.now();
    const request = isChanged
      ? savePostDraft(
          draftKey,
          { ...content, savedAt: now, baseUpdatedAt: baseline.updatedAt },
          photos,
        )
      : deletePostDraft(draftKey);
    request.then(
      () => {
        setSavedAt(isChanged ? now : null);
        setIsFailed(false);
      },
      () => setIsFailed(true),
    );
  });

  const handleLoaded = useEffectEvent(
    (stored: Awaited<ReturnType<typeof loadPostDraft>>) => {
      const draft = parsePostDraft(stored.draft, Object.keys(initialFields));
      if (draft) {
        setFound({ draft: draft as PostDraft<Fields>, photos: stored.photos });
      }
      setIsLoaded(true);
    },
  );

  const startOver = () => {
    isSubmittedRef.current = false;
    setFields(initialFields);
    cover.reset(cover.imageUrl);
    detailImages.restore(toSortedDetailImageItems(post?.detailImages ?? []), []);
    setSavedAt(null);
    setResetCount((previous) => previous + 1);
  };

  const handleShown = useEffectEvent(() => {
    if (isSubmittedRef.current) {
      startOver();
      return;
    }

    // 떠나 있는 사이 글이 바뀌었으면 새로 연 것처럼 지금 글을 보이고, 쓰던 내용은 이어서 쓸지 묻는다.
    if (updatedAt !== baseline.updatedAt) {
      startOver();
      if (found === null && signature !== baseline.signature) {
        setFound({
          draft: {
            ...content,
            savedAt: savedAt ?? Date.now(),
            baseUpdatedAt: baseline.updatedAt,
          },
          photos,
        });
      }
    }
  });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 보관된 화면이 다시 보인 것은 effect 가 다시 도는 것으로만 알 수 있다.
    handleShown();
  }, []);

  useEffect(() => {
    // 읽지 못한 폼은 다시 보일 때도 읽지 않는다. 그사이 쓴 글을 옛 내용으로 바꾸게 될 수 있다.
    if (isLoaded || isFailed) {
      return;
    }

    let isStale = false;
    loadPostDraft(draftKey).then(
      (stored) => {
        if (!isStale) {
          handleLoaded(stored);
        }
      },
      // 이전 내용이 있는지 모르는 채로 저장하면 덮어쓸 수 있어 자동 저장을 켜지 않는다.
      () => {
        if (!isStale) {
          setIsFailed(true);
        }
      },
    );
    return () => {
      isStale = true;
    };
  }, [draftKey, isLoaded, isFailed]);

  useEffect(() => {
    if (!canSave || signature === handledSignature) {
      return;
    }

    const timer = setTimeout(() => flush(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [canSave, signature, handledSignature]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      flush();
    };
  }, []);

  const restore = () => {
    if (!found) {
      return;
    }

    const serverItems = toSortedDetailImageItems(post?.detailImages ?? []);
    const merged = mergeDraftDetailImages(
      found.draft,
      serverItems.map((item) => item.id),
    );
    setFields(found.draft.fields);
    cover.setFile(found.photos.get(found.draft.coverPhotoId ?? "") ?? null);
    detailImages.restore(
      merged.detailImages.flatMap((image) => {
        if (image.source === "existing") {
          return serverItems.filter((item) => item.id === image.id);
        }
        const file = found.photos.get(image.photoId);
        return file ? [createNewUploadImageItem(file)] : [];
      }),
      merged.deletedImageIds,
    );
    // 다시 수정됐다는 알림을 보고 이어 쓰는 것이므로 지금 글을 새 기준으로 삼아 다시 저장한다.
    setBaseline((previous) => ({ ...previous, updatedAt }));
    setHandledSignature(null);
    setFound(null);
  };

  const remove = () => {
    // 지우지 못하면 다음에 열 때 한 번 더 묻게 될 뿐이라 알리지 않는다.
    deletePostDraft(draftKey).catch(() => {});
  };

  return {
    /** 이어서 쓸지 고르기를 기다리는 이전 내용. 있으면 폼을 잠근다. */
    pending: found && {
      savedAt: found.draft.savedAt,
      isOutdated: found.draft.baseUpdatedAt !== updatedAt,
    },
    restore,
    discard: () => {
      setFound(null);
      remove();
    },
    /** 글이 서버에 저장되면 부른다. */
    finish: () => {
      isSubmittedRef.current = true;
      setSavedAt(null);
      remove();
    },
    savedAt,
    isFailed,
  };
};

export type PostDraftState = ReturnType<typeof usePostDraft>;
