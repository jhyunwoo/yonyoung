"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { adminResourceApi } from "@/features/dashboard/client/admin-api";
import { usePostDraft } from "@/features/dashboard/client/use-post-draft";
import { PRESIGN_PATHS } from "@/features/media/client/presign-upload";
import {
  type UploadedCover,
  uploadCoverOnce,
} from "@/features/media/client/upload-cover-once";
import {
  readNewUploadImageItems,
  uploadDetailImages,
} from "@/features/media/client/detail-image-upload";
import { createWeightedUploadProgressTracker } from "@/features/media/model/weighted-upload-progress";
import { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";
import { useDetailImageField } from "@/features/media/client/use-detail-image-field";
import FormSubmitButton from "@/app/(dashboard)/_components/form-submit-button";
import { useGuardedSubmit } from "@/shared/react/use-guarded-submit";
import DateRangeFields from "@/app/(dashboard)/_components/date-range-fields";
import CoverImageField from "@/app/(dashboard)/_components/media/cover-image-field";
import DetailImagesField from "@/app/(dashboard)/_components/media/detail-images-field";
import RichTextEditor from "@/app/(dashboard)/_components/lazy-rich-text-editor";
import {
  PostDraftNotice,
  PostDraftStatus,
} from "@/app/(dashboard)/dashboard/[generationName]/_components/post-draft-notice";
import { rememberDetailUploadFailure } from "@/app/(dashboard)/dashboard/[generationName]/_lib/detail-upload-failure";
import { readExhibitionErrorMessage } from "@/app/(dashboard)/dashboard/[generationName]/exhibitions/_components/exhibition-shared";
import {
  EMPTY_RICH_TEXT_HTML,
  hasMeaningfulRichTextHtml,
} from "@/features/media/model/rich-text";
import { validateDateRange } from "@/shared/utils/date-input";

const EMPTY_FIELDS = {
  title: "",
  place: "",
  placeAddress: "",
  descriptionHtml: EMPTY_RICH_TEXT_HTML,
  startDateInput: "",
  endDateInput: "",
};

type ExhibitionCreateFormProps = {
  userId: string;
  generationId: string;
  generationPath: string;
  generationName: string;
};

export default function ExhibitionCreateForm({
  userId,
  generationId,
  generationPath,
  generationName,
}: ExhibitionCreateFormProps) {
  const router = useRouter();

  const [fields, setFields] = useState(EMPTY_FIELDS);
  const { title, place, placeAddress, descriptionHtml, startDateInput, endDateInput } =
    fields;
  const setField = (patch: Partial<typeof fields>) =>
    setFields((previous) => ({ ...previous, ...patch }));
  const cover = useSelectedImageFile();
  const coverFile = cover.selectedFile;
  const uploadedCoverRef = useRef<UploadedCover | null>(null);
  const detailImages = useDetailImageField();
  const [isSaving, setIsSaving] = useState(false);
  const [uploadProgressPercent, setUploadProgressPercent] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const draft = usePostDraft({
    kind: "exhibition",
    userId,
    generationId,
    post: null,
    initialFields: EMPTY_FIELDS,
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
    endDateInput.trim().length === 0 ||
    coverFile === null;

  const handleSubmit = async () => {
    setErrorMessage(null);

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

    if (!coverFile) {
      setErrorMessage("대표 이미지 파일을 선택해 주세요.");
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
      const newDetailImages = readNewUploadImageItems(detailImages.items);
      const uploadProgress = createWeightedUploadProgressTracker({
        detailCount: newDetailImages.length,
        onProgress: setUploadProgressPercent,
      });

      // 등록 요청이 실패해 다시 저장할 때 같은 대표 사진을 R2에 또 올리지 않는다.
      const coverImageUrl = await uploadCoverOnce({
        cacheRef: uploadedCoverRef,
        file: coverFile,
        presignPath: PRESIGN_PATHS.exhibitionCover,
        onProgress: uploadProgress.reportCoverProgress,
      });

      const createdExhibition = await adminResourceApi.createExhibition({
        title: trimmedTitle,
        place: trimmedPlace,
        placeAddress: placeAddress.trim() || null,
        description: descriptionHtml,
        startDate: dateRangeResult.startDate,
        endDate: dateRangeResult.endDate,
        coverImageUrl,
        generationId,
      });
      // 세부 사진이 실패해도 글은 이미 올라갔다. 남겨 두면 이어서 쓰다가 같은 글을 또 올린다.
      draft.finish();

      if (newDetailImages.length > 0) {
        try {
          const uploadedDetailImages = await uploadDetailImages({
            presignPath: PRESIGN_PATHS.exhibitionDetail,
            items: newDetailImages,
            onProgress: uploadProgress.reportDetailProgress,
          });

          await adminResourceApi.addExhibitionImages(
            createdExhibition.id,
            uploadedDetailImages,
          );
        } catch (detailUploadError) {
          rememberDetailUploadFailure(
            createdExhibition.id,
            readExhibitionErrorMessage(detailUploadError),
          );
          router.push(
            `${generationPath}/exhibitions/${createdExhibition.id}/edit?error=detail-upload-failed`,
          );
          return;
        }
      }

      router.push(`${generationPath}/exhibitions/${createdExhibition.id}`);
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
        {generationName} 전시 추가
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-ink-muted md:text-base">
        대표 사진은 꼭 등록해야 하며, 세부 사진은 필요할 때 여러 장 추가할 수 있습니다.
      </p>

      <PostDraftNotice draft={draft} />

      <form className="mt-6 space-y-4" onSubmit={submitForm}>
        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink">전시 제목</span>
          <input
            value={title}
            onChange={(event) => setField({ title: event.target.value })}
            disabled={isLocked}
            placeholder="예: 연영회 60기 정기전"
            className="w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-semibold text-ink">전시 장소</span>
          <input
            value={place}
            onChange={(event) => setField({ place: event.target.value })}
            disabled={isLocked}
            placeholder="예: 서울시립미술관"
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
            placeholder="예: 서울특별시 마포구 월드컵북로1길 74"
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
          testIdPrefix="exhibition-create"
          cover={cover}
          disabled={isLocked}
        />

        <DetailImagesField
          testIdPrefix="exhibition-create"
          variant="create"
          field={detailImages}
          disabled={isLocked}
          uploadProgressPercent={uploadProgressPercent}
        />

        {errorMessage ? (
          <p className="rounded-lg border border-danger-hairline bg-danger-soft px-4 py-3 text-sm text-danger-text">
            {errorMessage}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <FormSubmitButton
            pending={isSaving}
            data-testid="exhibition-create-submit"
            disabled={isSubmitDisabled}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-60"
            idleLabel="전시 생성"
            pendingLabel="저장 중..."
          />
          <Link
            href={`${generationPath}/exhibitions`}
            className="rounded-lg border border-hairline-strong px-4 py-2 text-sm font-semibold text-ink-secondary"
          >
            목록으로
          </Link>
          <PostDraftStatus draft={draft} />
        </div>
      </form>
    </section>
  );
}
