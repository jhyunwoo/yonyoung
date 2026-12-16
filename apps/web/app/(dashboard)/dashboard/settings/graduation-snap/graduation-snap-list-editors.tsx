"use client";

import { GRADUATION_SNAP_LIMITS } from "@yonyoung/contracts/graduation-snap";
import LazyRichTextEditor from "@/app/(dashboard)/_components/lazy-rich-text-editor";
import {
  ADD_BUTTON_CLASS_NAME,
  ItemControls,
  TextField,
} from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-fields";
import {
  moveListItem,
  type GraduationSnapDeliveryStepDraft,
  type GraduationSnapNoticeDraft,
  type GraduationSnapPackageDraft,
} from "@/features/dashboard/graduation-snap/graduation-snap-form";
import { EMPTY_RICH_TEXT_HTML } from "@/features/media/rich-text/rich-text";

/*
  패키지 · 사진 제공 단계 · 안내 카드 목록 편집기.
  공개 페이지는 목록 순서대로 그리므로 위로/아래로 버튼으로 순서를 바꾼다.
  새 항목의 key 는 브라우저에서만 만들어지므로 서버 렌더와 어긋나지 않는다.
*/

const newKey = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;

type ListEditorProps<T> = {
  items: T[];
  onChange: (items: T[]) => void;
  disabled: boolean;
};

const ITEM_CARD_CLASS_NAME = "rounded-lg border border-hairline bg-surface-sunken p-4";

export function PackagesEditor({
  items,
  onChange,
  disabled,
}: ListEditorProps<GraduationSnapPackageDraft>) {
  const update = (index: number, patch: Partial<GraduationSnapPackageDraft>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="space-y-4" data-testid="graduation-snap-packages-editor">
      {items.map((item, index) => {
        const itemLabel = `패키지 ${index + 1}`;
        return (
          <div key={item.key} className={ITEM_CARD_CLASS_NAME}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{itemLabel}</p>
              <ItemControls
                testIdPrefix={`graduation-snap-package-${index + 1}`}
                itemLabel={itemLabel}
                index={index}
                count={items.length}
                disabled={disabled}
                onMove={(delta) => onChange(moveListItem(items, index, delta))}
                onRemove={() => onChange(items.filter((_, i) => i !== index))}
              />
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <TextField
                label="이름"
                value={item.name}
                onChange={(name) => update(index, { name })}
                maxLength={GRADUATION_SNAP_LIMITS.packageNameMaxLength}
                disabled={disabled}
                placeholder="예: 개인"
              />
              <TextField
                label="뱃지 (선택)"
                value={item.badge}
                onChange={(badge) => update(index, { badge })}
                maxLength={GRADUATION_SNAP_LIMITS.packageBadgeMaxLength}
                disabled={disabled}
                placeholder="예: 친구와 함께!"
              />
              <TextField
                label="가격"
                value={item.price}
                onChange={(price) => update(index, { price })}
                maxLength={GRADUATION_SNAP_LIMITS.packagePriceMaxLength}
                disabled={disabled}
                placeholder="예: 80,000원"
              />
            </div>
            <PackageDetailsEditor
              packageIndex={index}
              items={item.details}
              onChange={(details) => update(index, { details })}
              disabled={disabled}
            />
          </div>
        );
      })}
      <button
        type="button"
        className={ADD_BUTTON_CLASS_NAME}
        disabled={disabled || items.length >= GRADUATION_SNAP_LIMITS.packagesMaxItems}
        onClick={() =>
          onChange([
            ...items,
            { key: newKey("package"), name: "", badge: "", price: "", details: [] },
          ])
        }
        data-testid="graduation-snap-package-add"
      >
        + 패키지 추가 (최대 {GRADUATION_SNAP_LIMITS.packagesMaxItems}개)
      </button>
    </div>
  );
}

function PackageDetailsEditor({
  packageIndex,
  items,
  onChange,
  disabled,
}: ListEditorProps<GraduationSnapPackageDraft["details"][number]> & {
  packageIndex: number;
}) {
  const packageNumber = packageIndex + 1;
  const update = (index: number, patch: { label?: string; value?: string }) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="mt-4 space-y-3 border-t border-hairline pt-4">
      <p className="text-xs font-semibold text-ink-secondary">구성 항목</p>
      {items.map((detail, index) => {
        const itemLabel = `패키지 ${packageNumber} 구성 항목 ${index + 1}`;
        return (
          <div
            key={detail.key}
            className="grid gap-3 md:grid-cols-[10rem_1fr_auto] md:items-end"
          >
            <TextField
              label="항목 이름"
              value={detail.label}
              onChange={(label) => update(index, { label })}
              maxLength={GRADUATION_SNAP_LIMITS.packageDetailLabelMaxLength}
              disabled={disabled}
              placeholder="예: 촬영 시간"
            />
            <TextField
              label="내용"
              value={detail.value}
              onChange={(value) => update(index, { value })}
              maxLength={GRADUATION_SNAP_LIMITS.packageDetailValueMaxLength}
              disabled={disabled}
              placeholder="예: 1시간"
            />
            <ItemControls
              testIdPrefix={`graduation-snap-package-${packageNumber}-detail-${index + 1}`}
              itemLabel={itemLabel}
              index={index}
              count={items.length}
              disabled={disabled}
              onMove={(delta) => onChange(moveListItem(items, index, delta))}
              onRemove={() => onChange(items.filter((_, i) => i !== index))}
            />
          </div>
        );
      })}
      <button
        type="button"
        className={ADD_BUTTON_CLASS_NAME}
        disabled={
          disabled || items.length >= GRADUATION_SNAP_LIMITS.packageDetailsMaxItems
        }
        onClick={() =>
          onChange([...items, { key: newKey("detail"), label: "", value: "" }])
        }
        data-testid={`graduation-snap-package-${packageNumber}-detail-add`}
      >
        + 구성 항목 추가
      </button>
    </div>
  );
}

export function DeliveryStepsEditor({
  items,
  onChange,
  disabled,
}: ListEditorProps<GraduationSnapDeliveryStepDraft>) {
  const update = (index: number, patch: { title?: string; body?: string }) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="space-y-4" data-testid="graduation-snap-steps-editor">
      {items.map((step, index) => {
        const itemLabel = `단계 ${index + 1}`;
        return (
          <div key={step.key} className={ITEM_CARD_CLASS_NAME}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{itemLabel}</p>
              <ItemControls
                testIdPrefix={`graduation-snap-step-${index + 1}`}
                itemLabel={itemLabel}
                index={index}
                count={items.length}
                disabled={disabled}
                onMove={(delta) => onChange(moveListItem(items, index, delta))}
                onRemove={() => onChange(items.filter((_, i) => i !== index))}
              />
            </div>
            <div className="mt-4 grid gap-4">
              <TextField
                label="제목"
                value={step.title}
                onChange={(title) => update(index, { title })}
                maxLength={GRADUATION_SNAP_LIMITS.deliveryStepTitleMaxLength}
                disabled={disabled}
              />
              <TextField
                label="설명"
                value={step.body}
                onChange={(body) => update(index, { body })}
                maxLength={GRADUATION_SNAP_LIMITS.deliveryStepBodyMaxLength}
                disabled={disabled}
                multiline
              />
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className={ADD_BUTTON_CLASS_NAME}
        disabled={
          disabled || items.length >= GRADUATION_SNAP_LIMITS.deliveryStepsMaxItems
        }
        onClick={() => onChange([...items, { key: newKey("step"), title: "", body: "" }])}
        data-testid="graduation-snap-step-add"
      >
        + 단계 추가 (최대 {GRADUATION_SNAP_LIMITS.deliveryStepsMaxItems}개)
      </button>
    </div>
  );
}

export function NoticesEditor({
  items,
  onChange,
  disabled,
}: ListEditorProps<GraduationSnapNoticeDraft>) {
  const update = (index: number, patch: { title?: string; bodyHtml?: string }) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div className="space-y-4" data-testid="graduation-snap-notices-editor">
      {items.map((notice, index) => {
        const itemLabel = `안내 카드 ${index + 1}`;
        return (
          <div key={notice.key} className={ITEM_CARD_CLASS_NAME}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{itemLabel}</p>
              <ItemControls
                testIdPrefix={`graduation-snap-notice-${index + 1}`}
                itemLabel={itemLabel}
                index={index}
                count={items.length}
                disabled={disabled}
                onMove={(delta) => onChange(moveListItem(items, index, delta))}
                onRemove={() => onChange(items.filter((_, i) => i !== index))}
              />
            </div>
            <div className="mt-4 space-y-4">
              <TextField
                label="제목"
                value={notice.title}
                onChange={(title) => update(index, { title })}
                maxLength={GRADUATION_SNAP_LIMITS.noticeItemTitleMaxLength}
                disabled={disabled}
              />
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-ink-secondary">본문</p>
                <LazyRichTextEditor
                  value={notice.bodyHtml}
                  onChange={(bodyHtml) => update(index, { bodyHtml })}
                  disabled={disabled}
                />
              </div>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className={ADD_BUTTON_CLASS_NAME}
        disabled={disabled || items.length >= GRADUATION_SNAP_LIMITS.noticesMaxItems}
        onClick={() =>
          onChange([
            ...items,
            { key: newKey("notice"), title: "", bodyHtml: EMPTY_RICH_TEXT_HTML },
          ])
        }
        data-testid="graduation-snap-notice-add"
      >
        + 안내 카드 추가 (최대 {GRADUATION_SNAP_LIMITS.noticesMaxItems}개)
      </button>
    </div>
  );
}
