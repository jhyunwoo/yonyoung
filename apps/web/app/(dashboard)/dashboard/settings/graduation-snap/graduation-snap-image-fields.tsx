"use client";

import { IMAGE_UPLOAD_ACCEPT } from "@yonyoung/contracts";
import {
  GRADUATION_SNAP_LIMITS,
  type ApiGraduationSnapImage,
} from "@yonyoung/contracts/graduation-snap";
import { useMemo } from "react";
import CoverImageField from "@/app/(dashboard)/_components/media/cover-image-field";
import { FILE_SELECT_BUTTON_CLASS_NAME } from "@/app/(dashboard)/_components/media/file-select-button";
import SortableImageGrid from "@/app/(dashboard)/_components/sortable-image-grid";
import type { DetailImageField } from "@/features/media/client/use-detail-image-field";
import type { useSelectedImageFile } from "@/features/media/client/use-selected-image-file";

type SingleImageFieldProps = {
  testIdPrefix: "graduation-snap-poster" | "graduation-snap-feature";
  label: string;
  hint: string;
  /** 지금 저장돼 있는 사진. 지우면 null 이 된다. */
  image: ApiGraduationSnapImage | null;
  cover: ReturnType<typeof useSelectedImageFile>;
  /** 저장된 사진을 지운다(저장하면 null 로 보낸다). */
  onRemove: () => void;
  disabled: boolean;
};

/**
 * 포스터·대표 사진 한 장. 고른 파일은 저장할 때 올린다.
 * 둘 다 비워 둘 수 있고, 비우면 공개 페이지에 자리 표시가 보인다.
 *
 * "선택 취소"는 아직 올리지 않은 파일만 버리고 저장된 사진으로 돌아간다.
 * "비우기"는 저장된 사진을 지운다. 둘을 나눠 두어야 고른 파일을 물리려다 저장된 사진까지
 * 지우는 일이 없다.
 */
export function SingleImageField({
  testIdPrefix,
  label,
  hint,
  image,
  cover,
  onRemove,
  disabled,
}: SingleImageFieldProps) {
  return (
    <div className="space-y-2">
      <CoverImageField
        testIdPrefix={testIdPrefix}
        cover={cover}
        disabled={disabled}
        currentImage={image ? { url: image.imageUrl, alt: `현재 ${label}` } : undefined}
        label={label}
        optional
      />
      <p className="text-xs text-ink-muted">{hint}</p>
      {cover.selectedFile !== null || image !== null ? (
        <div className="flex flex-wrap gap-2">
          {cover.selectedFile !== null ? (
            <button
              type="button"
              className="inline-flex min-h-9 items-center rounded-lg border border-hairline-strong bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => cover.reset(cover.imageUrl)}
              disabled={disabled}
              data-testid={`${testIdPrefix}-cancel`}
            >
              선택 취소
            </button>
          ) : null}
          {image !== null ? (
            <button
              type="button"
              className="inline-flex min-h-9 items-center rounded-lg border border-danger-hairline bg-surface px-2.5 text-xs font-semibold text-danger-text transition hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50"
              onClick={onRemove}
              disabled={disabled}
              data-testid={`${testIdPrefix}-remove`}
            >
              {label} 비우기
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type PortfolioImagesFieldProps = {
  field: DetailImageField;
  disabled: boolean;
};

/** 포트폴리오 사진 목록. 끌어서 순서를 바꾸고, 새로 고른 사진은 저장할 때 올린다. */
export function PortfolioImagesField({ field, disabled }: PortfolioImagesFieldProps) {
  const { items, inputRef, openPicker, onFilesChange, remove, reorder } = field;
  const isFull = items.length >= GRADUATION_SNAP_LIMITS.portfolioImagesMaxItems;
  // 글자를 입력할 때마다 정렬 그리드까지 다시 그리지 않도록 목록이 바뀔 때만 새로 만든다.
  const gridItems = useMemo(
    () =>
      items.map((item, index) => ({
        id: item.id,
        imageUrl: item.imageUrl,
        label: item.file?.name ?? `포트폴리오 사진 ${index + 1}`,
        alt: `포트폴리오 사진 ${index + 1}`,
        subtitle: item.source === "existing" ? "저장됨" : "새 사진 · 저장할 때 올립니다",
      })),
    [items],
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={FILE_SELECT_BUTTON_CLASS_NAME}
          onClick={openPicker}
          disabled={disabled || isFull}
          data-testid="graduation-snap-portfolio-select"
        >
          사진 추가
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={IMAGE_UPLOAD_ACCEPT}
          multiple
          onChange={onFilesChange}
          disabled={disabled || isFull}
          className="sr-only"
          aria-label="포트폴리오 사진 파일"
          data-testid="graduation-snap-portfolio-input"
        />
        <p className="text-xs text-ink-muted">
          {items.length} / {GRADUATION_SNAP_LIMITS.portfolioImagesMaxItems}장 · 끌어서
          순서를 바꿀 수 있습니다.
        </p>
      </div>
      <SortableImageGrid
        items={gridItems}
        onReorder={reorder}
        onRemoveItem={remove}
        disabled={disabled}
        emptyMessage="등록된 포트폴리오 사진이 없습니다."
      />
    </div>
  );
}
