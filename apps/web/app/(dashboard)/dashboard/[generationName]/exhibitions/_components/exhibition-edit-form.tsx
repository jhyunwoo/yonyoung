"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ApiExhibition } from "@yonyoung/contracts";
import { adminResourceApi } from "@/features/dashboard/client/admin-api";
import { usePostDraft } from "@/features/dashboard/client/use-post-draft";
import {
  readNewUploadImageItems,
  type UploadedDetailImage,
} from "@/features/media/client/detail-image-upload";
import { syncDetailImages } from "@/features/media/client/detail-image-sync";
import { createWeightedUploadProgressTracker } from "@/features/media/model/weighted-upload-progress";
import { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";
import { PRESIGN_PATHS } from "@/features/media/client/presign-upload";
import {
  type UploadedCover,
  uploadCoverOnce,
} from "@/features/media/client/upload-cover-once";
import {
  toSortedDetailImageItems,
  useDetailImageField,
} from "@/features/media/client/use-detail-image-field";
import AuditHistoryPanel from "@/app/(dashboard)/_components/audit-history-panel";
import FormSubmitButton from "@/app/(dashboard)/_components/form-submit-button";
import { useGuardedSubmit } from "@/shared/react/use-guarded-submit";
import LastUpdatedMeta from "@/app/(dashboard)/_components/last-updated-meta";
import DateRangeFields from "@/app/(dashboard)/_components/date-range-fields";
import CoverImageField from "@/app/(dashboard)/_components/media/cover-image-field";
import DetailImagesField from "@/app/(dashboard)/_components/media/detail-images-field";
import RichTextEditor from "@/app/(dashboard)/_components/lazy-rich-text-editor";
import {
  PostDraftNotice,
  PostDraftStatus,
} from "@/app/(dashboard)/dashboard/[generationName]/_components/post-draft-notice";
import { withDetailUploadFailureReason } from "@/app/(dashboard)/dashboard/[generationName]/_lib/detail-upload-failure";
import { readExhibitionErrorMessage } from "@/app/(dashboard)/dashboard/[generationName]/exhibitions/_components/exhibition-shared";
import {
  EMPTY_RICH_TEXT_HTML,
  hasMeaningfulRichTextHtml,
} from "@/features/media/model/rich-text";
import { formatTimestampToDateInput, validateDateRange } from "@/shared/utils/date-input";

type ExhibitionEditFormProps = {
  userId: string;
  exhibition: ApiExhibition;
  generationId: string;
  generationName: string;
  generationPath: string;
  initialMessage: string | null;
};

export default function ExhibitionEditForm({
  userId,
  exhibition,
  generationId,
  generationName,
  generationPath,
  initialMessage,
}: ExhibitionEditFormProps) {
  const router = useRouter();
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(() =>
    withDetailUploadFailureReason(initialMessage, exhibition.id),
  );

  const initialFields = {
    title: exhibition.title,
    place: exhibition.place,
    placeAddress: exhibition.placeAddress ?? "",
    descriptionHtml:
      exhibition.description.length > 0 ? exhibition.description : EMPTY_RICH_TEXT_HTML,
    startDateInput: formatTimestampToDateInput(exhibition.startDate),
    endDateInput: formatTimestampToDateInput(exhibition.endDate),
  };
  const [fields, setFields] = useState(initialFields);
  const { title, place, placeAddress, descriptionHtml, startDateInput, endDateInput } =
    fields;
  const setField = (patch: Partial<typeof fields>) =>
    setFields((previous) => ({ ...previous, ...patch }));
  const cover = useSelectedImageFile();
  const coverFile = cover.selectedFile;
  const detailImages = useDetailImageField(() =>
    toSortedDetailImageItems(exhibition.detailImages),
  );
  // 저장이 중간에 실패했을 때 재시도가 이미 끝난 업로드를 반복하지 않도록 결과를 기억한다.
  const uploadedCoverRef = useRef<UploadedCover | null>(null);
  const detailUploadCacheRef = useRef(new Map<string, UploadedDetailImage>());
  const [uploadProgressPercent, setUploadProgressPercent] = useState<number | null>(null);
  const draft = usePostDraft({
    kind: "exhibition",
    userId,
    generationId,
    post: exhibition,
    initialFields,
    fields,
    setFields,
    cover,
    detailImages,
    isSaving,
  });
  const isLocked = isSaving || draft.pending !== null;

  const isSubmitDisabled =
    isLocked ||
    title.trim().length === 0 ||
    place.trim().length === 0 ||
    !hasMeaningfulRichTextHtml(descriptionHtml) ||
    startDateInput.trim().length === 0 ||
    endDateInput.trim().length === 0;

  const handleSubmit = async () => {
    setErrorMessage(null);
    setNoticeMessage(null);

    const trimmedTitle = title.trim();
    const trimmedPlace = place.trim();
    if (!trimmedTitle || !trimmedPlace) {
      setErrorMessage("전시 제목과 장소를 모두 입력해 주세요.");
      return;
    }

    if (!hasMeaningfulRichTextHtml(descriptionHtml)) {
      setErrorMessage("전시 상세 설명을 입력해 주세요.");
      return;
    }

    const dateRangeResult = validateDateRange({ startDateInput, endDateInput }, "전시");
    if ("errorMessage" in dateRangeResult) {
      setErrorMessage(dateRangeResult.errorMessage);
      return;
    }

    setIsSaving(true);
    setUploadProgressPercent(0);

    try {
      const newOrder = readNewUploadImageItems(detailImages.items);
      const uploadProgress = createWeightedUploadProgressTracker({
        detailCount: newOrder.length,
        hasCover: coverFile !== null,
        onProgress: setUploadProgressPercent,
      });

      let nextCoverImageUrl = exhibition.coverImageUrl;
      if (coverFile) {
        // 이전 시도에서 이미 올린 대표 사진이면 다시 올리지 않는다.
        nextCoverImageUrl = await uploadCoverOnce({
          cacheRef: uploadedCoverRef,
          file: coverFile,
          presignPath: PRESIGN_PATHS.exhibitionCover,
          onProgress: uploadProgress.reportCoverProgress,
        });
      }

      await adminResourceApi.updateExhibition(exhibition.id, {
        title: trimmedTitle,
        place: trimmedPlace,
        placeAddress: placeAddress.trim() || null,
        description: descriptionHtml,
        startDate: dateRangeResult.startDate,
        endDate: dateRangeResult.endDate,
        coverImageUrl: nextCoverImageUrl,
        generationId,
      });

      await syncDetailImages({
        presignPath: PRESIGN_PATHS.exhibitionDetail,
        items: detailImages.items,
        deletedImageIds: detailImages.deletedImageIds,
        uploadCache: detailUploadCacheRef.current,
        onProgress: uploadProgress.reportDetailProgress,
        api: {
          deleteImage: (imageId) =>
            adminResourceApi.deleteExhibitionImage(exhibition.id, imageId),
          addImages: (images) =>
            adminResourceApi.addExhibitionImages(exhibition.id, images),
          reorderImages: (items) =>
            adminResourceApi.updateExhibitionImages(exhibition.id, items),
        },
        onImagesDeleted: detailImages.forgetDeletedImageIds,
        onImagesPersisted: detailImages.markItemsPersisted,
      });
      draft.finish();

      router.push(`${generationPath}/exhibitions/${exhibition.id}`);
    } catch (error) {
      setErrorMessage(readExhibitionErrorMessage(error));
    } finally {
      setIsSaving(false);
      setUploadProgressPercent(null);
    }
  };
  const submitForm = useGuardedSubmit(handleSubmit);

  return (
    <section className="mx-auto w-full max-w-5xl rounded-lg border border-hairline bg-surface p-6 md:p-8">
      <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
        Exhibitions
      </p>
      <h1 className="mt-2 text-2xl font-bold text-ink md:text-3xl">
        {generationName} 전시 수정
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-muted md:text-base">
        전시 기본 정보와 사진을 함께 수정할 수 있습니다.
      </p>

      {noticeMessage ? (
        <p className="mt-6 rounded-lg border border-warning-hairline bg-warning-soft px-4 py-3 text-sm text-warning-text">
          {noticeMessage}
        </p>
      ) : null}

      {errorMessage ? (
        <p className="mt-6 rounded-lg border border-danger-hairline bg-danger-soft px-4 py-3 text-sm text-danger-text">
          {errorMessage}
        </p>
      ) : null}

      <PostDraftNotice draft={draft} />

      <form className="mt-6 space-y-6" onSubmit={submitForm}>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink">전시 제목</span>
          <input
            value={title}
            onChange={(event) => setField({ title: event.target.value })}
            disabled={isLocked}
            className="w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink">전시 장소</span>
          <input
            value={place}
            onChange={(event) => setField({ place: event.target.value })}
            disabled={isLocked}
            className="w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink">전시 장소 주소 (선택)</span>
          <input
            value={placeAddress}
            onChange={(event) => setField({ placeAddress: event.target.value })}
            // API 한도와 같다. 넘치면 대표 사진을 올린 뒤에야 거절되므로 입력에서 막는다
            maxLength={200}
            disabled={isLocked}
            className="w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm"
          />
          <span className="block text-xs text-ink-muted">
            지도에서 찾을 수 있는 도로명 주소를 적으면 검색 결과에 전시 위치로 표시됩니다.
          </span>
        </label>

        <div className="space-y-1">
          <span className="text-sm font-semibold text-ink">전시 상세 설명</span>
          <RichTextEditor
            value={descriptionHtml}
            onChange={(value) => setField({ descriptionHtml: value })}
            disabled={isLocked}
          />
        </div>

        <DateRangeFields
          startDate={startDateInput}
          endDate={endDateInput}
          onStartDateChange={(value) => setField({ startDateInput: value })}
          onEndDateChange={(value) => setField({ endDateInput: value })}
          disabled={isLocked}
        />

        <CoverImageField
          testIdPrefix="exhibition-edit"
          cover={cover}
          disabled={isLocked}
          currentImage={{
            url: exhibition.coverImageUrl,
            alt: `${exhibition.title} 대표 이미지`,
          }}
        />

        <DetailImagesField
          testIdPrefix="exhibition-edit"
          variant="edit"
          field={detailImages}
          disabled={isLocked}
          uploadProgressPercent={uploadProgressPercent}
        />

        <LastUpdatedMeta
          updatedAt={exhibition.updatedAt}
          updatedBy={exhibition.updatedBy}
          className="text-xs text-ink-muted"
        />

        <div className="flex flex-wrap gap-2">
          <FormSubmitButton
            pending={isSaving}
            data-testid="exhibition-edit-submit"
            disabled={isSubmitDisabled}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-60"
            idleLabel="수정 저장"
            pendingLabel="저장 중..."
          />
          <Link
            href={`${generationPath}/exhibitions/${exhibition.id}`}
            className="rounded-lg border border-hairline-strong px-4 py-2 text-sm font-semibold text-ink-secondary"
          >
            상세로
          </Link>
          <Link
            href={`${generationPath}/exhibitions`}
            className="rounded-lg border border-hairline-strong px-4 py-2 text-sm font-semibold text-ink-secondary"
          >
            목록으로
          </Link>
          <PostDraftStatus draft={draft} />
        </div>
      </form>

      <div className="mt-6">
        <AuditHistoryPanel resourceType="exhibition" resourceId={exhibition.id} />
      </div>
    </section>
  );
}
