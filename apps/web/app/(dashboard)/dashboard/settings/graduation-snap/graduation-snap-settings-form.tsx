"use client";

import {
  GRADUATION_SNAP_LIMITS,
  type ApiGraduationSnap,
  type ApiGraduationSnapImage,
} from "@yonyoung/contracts/graduation-snap";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import AuditHistoryPanel from "@/app/(dashboard)/_components/audit-history-panel";
import DateRangeFields from "@/app/(dashboard)/_components/date-range-fields";
import FormSubmitButton from "@/app/(dashboard)/_components/form-submit-button";
import { ButtonLink } from "@/app/(dashboard)/_components/ui/button-link";
import { useToast } from "@/app/(dashboard)/_components/ui/toast-provider";
import UploadProgressBar from "@/app/(dashboard)/_components/upload-progress-bar";
import {
  FormSection,
  TextField,
} from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-fields";
import {
  PortfolioImagesField,
  SingleImageField,
} from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-image-fields";
import {
  DeliveryStepsEditor,
  NoticesEditor,
  PackagesEditor,
} from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-list-editors";
import { adminResourceApi } from "@/features/dashboard/api/admin-api/resources";
import { PRESIGN_PATHS } from "@/features/dashboard/api/admin-api/upload";
import {
  buildGraduationSnapTextInput,
  toGraduationSnapDraft,
  toGraduationSnapImageInput,
  validateGraduationSnapTextInput,
  type GraduationSnapDraft,
} from "@/features/dashboard/graduation-snap/graduation-snap-form";
import { readImageDimensions } from "@/features/media/images/read-image-dimensions";
import {
  readNewUploadImageItems,
  uploadDetailImages,
} from "@/features/media/upload/detail-image-upload";
import { createExistingUploadImageItem } from "@/features/media/upload/image-upload-state";
import {
  uploadCoverOnce,
  type UploadedCover,
} from "@/features/media/upload/upload-cover-once";
import { useDetailImageField } from "@/features/media/upload/use-detail-image-field";
import { useSelectedImageFile } from "@/features/media/upload/use-selected-image-file";
import { readErrorMessage } from "@/shared/http/read-error-message";
import { useGuardedSubmit } from "@/shared/react/use-guarded-submit";
import { useIsMounted } from "@/shared/react/use-is-mounted";

const ERROR_FALLBACK_MESSAGE =
  "졸업스냅 내용 저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";

const PUBLIC_PAGE_PATH = "/about/graduation-snap";

type ImageSize = { width: number | null; height: number | null };

const readImageSizes = (images: readonly ApiGraduationSnapImage[]) =>
  new Map<string, ImageSize>(
    images.map((image) => [image.imageUrl, { width: image.width, height: image.height }]),
  );

/** 포스터·대표 사진 한 장을 올리고 원본 크기와 함께 돌려준다. 크기를 못 읽으면(HEIC 등) null 이다. */
const uploadSingleImage = async (input: {
  file: File;
  cacheRef: { current: UploadedCover | null };
  onProgress: (progressPercent: number) => void;
}): Promise<ApiGraduationSnapImage> => {
  const [dimensions, imageUrl] = await Promise.all([
    readImageDimensions(input.file),
    uploadCoverOnce({
      cacheRef: input.cacheRef,
      file: input.file,
      presignPath: PRESIGN_PATHS.graduationSnapImage,
      onProgress: input.onProgress,
    }),
  ]);
  return toGraduationSnapImageInput({ imageUrl, ...dimensions });
};

type GraduationSnapSettingsFormProps = {
  /** 서버 컴포넌트가 읽어 내려 준 현재 내용. 읽기에 실패하면 폼 자체를 렌더링하지 않는다. */
  initialSnap: ApiGraduationSnap;
};

export default function GraduationSnapSettingsForm({
  initialSnap,
}: GraduationSnapSettingsFormProps) {
  const router = useRouter();
  const toast = useToast();
  const isMounted = useIsMounted();
  const [draft, setDraft] = useState(() => toGraduationSnapDraft(initialSnap));
  const [posterImage, setPosterImage] = useState(initialSnap.posterImage);
  const [featureImage, setFeatureImage] = useState(initialSnap.featureImage);
  const poster = useSelectedImageFile();
  const feature = useSelectedImageFile();
  // 같은 파일로 다시 저장하면 다시 올리지 않는다(활동·전시 폼과 같다).
  const posterUploadRef = useRef<UploadedCover | null>(null);
  const featureUploadRef = useRef<UploadedCover | null>(null);
  const portfolio = useDetailImageField(() =>
    initialSnap.portfolioImages.map((image, index) =>
      createExistingUploadImageItem({
        id: `portfolio-${index}`,
        imageUrl: image.imageUrl,
      }),
    ),
  );
  // 목록 항목은 주소만 들고 있으므로, 저장할 때 원본 크기는 여기서 주소로 다시 찾는다.
  const imageSizesRef = useRef<Map<string, ImageSize> | null>(null);
  imageSizesRef.current ??= readImageSizes(initialSnap.portfolioImages);

  const [isSaving, setIsSaving] = useState(false);
  const [uploadProgressPercent, setUploadProgressPercent] = useState<number | null>(null);
  // 저장할 때마다 올려서 변경 이력 패널이 방금 남긴 기록을 다시 읽게 한다.
  const [savedCount, setSavedCount] = useState(0);

  // 서버 렌더 직후 hydration 전에는 입력을 막는다(다른 설정 폼과 같다).
  const isFormDisabled = !isMounted || isSaving;

  const updateDraft = <K extends keyof GraduationSnapDraft>(
    field: K,
    value: GraduationSnapDraft[K],
  ) => setDraft((previous) => ({ ...previous, [field]: value }));

  const failSave = (message: string) =>
    toast({
      tone: "danger",
      title: "저장하지 못했습니다",
      description: message,
      duration: 0,
    });

  const handleSubmit = async () => {
    const textInput = buildGraduationSnapTextInput(draft);
    // 사진을 올린 뒤에 거절되면 올린 파일이 버려지므로, 글 내용은 업로드 전에 검사한다.
    const textError = validateGraduationSnapTextInput(textInput);
    if (textError) {
      failSave(textError);
      return;
    }
    if (portfolio.items.length > GRADUATION_SNAP_LIMITS.portfolioImagesMaxItems) {
      failSave(
        `포트폴리오 사진은 최대 ${GRADUATION_SNAP_LIMITS.portfolioImagesMaxItems}장까지 넣을 수 있습니다.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      const posterFile = poster.selectedFile;
      const featureFile = feature.selectedFile;
      const newPortfolioItems = readNewUploadImageItems(portfolio.items);

      // 세 갈래 업로드를 장수로 가중해 진행률 하나로 보여 준다.
      const weights = [posterFile ? 1 : 0, featureFile ? 1 : 0, newPortfolioItems.length];
      const totalWeight = weights[0]! + weights[1]! + weights[2]!;
      const progress = [0, 0, 0];
      const reportProgress = (slot: 0 | 1 | 2) => (percent: number) => {
        progress[slot] = percent;
        setUploadProgressPercent(
          Math.round(
            progress.reduce((sum, value, index) => sum + value * weights[index]!, 0) /
              totalWeight,
          ),
        );
      };
      if (totalWeight > 0) {
        setUploadProgressPercent(0);
      }

      const nextPosterImage = posterFile
        ? await uploadSingleImage({
            file: posterFile,
            cacheRef: posterUploadRef,
            onProgress: reportProgress(0),
          })
        : posterImage;
      const nextFeatureImage = featureFile
        ? await uploadSingleImage({
            file: featureFile,
            cacheRef: featureUploadRef,
            onProgress: reportProgress(1),
          })
        : featureImage;
      const uploaded = await uploadDetailImages({
        presignPath: PRESIGN_PATHS.graduationSnapImage,
        items: newPortfolioItems,
        onProgress: reportProgress(2),
      });

      // 올린 사진은 곧바로 "저장된 사진"으로 바꿔 둔다. 이어지는 저장이 실패해도 다시 올리지 않는다.
      // id 는 그대로 두어 목록 칸이 다시 그려지지 않게 한다.
      const sizes = imageSizesRef.current!;
      const persisted = new Map(
        newPortfolioItems.map((item, index) => {
          const image = uploaded[index]!;
          sizes.set(image.imageUrl, {
            width: image.width ?? null,
            height: image.height ?? null,
          });
          return [item.id, { id: item.id, imageUrl: image.imageUrl }] as const;
        }),
      );
      portfolio.markItemsPersisted(persisted);
      const portfolioImages = portfolio.items.map((item) => {
        const imageUrl = persisted.get(item.id)?.imageUrl ?? item.imageUrl;
        return toGraduationSnapImageInput({ imageUrl, ...sizes.get(imageUrl) });
      });

      const updated = await adminResourceApi.updateGraduationSnap({
        ...textInput,
        posterImage: nextPosterImage,
        featureImage: nextFeatureImage,
        portfolioImages,
      });

      setDraft(toGraduationSnapDraft(updated));
      setPosterImage(updated.posterImage);
      setFeatureImage(updated.featureImage);
      poster.reset("");
      feature.reset("");
      imageSizesRef.current = readImageSizes(updated.portfolioImages);
      setSavedCount((count) => count + 1);
      toast({
        tone: "success",
        title: "졸업스냅 내용을 저장했습니다",
        description: "공개 페이지에 바로 반영됩니다.",
      });
      router.refresh();
    } catch (error) {
      failSave(readErrorMessage(error, ERROR_FALLBACK_MESSAGE));
    } finally {
      setIsSaving(false);
      setUploadProgressPercent(null);
    }
  };
  const submitForm = useGuardedSubmit(handleSubmit);

  return (
    <>
      <form
        onSubmit={submitForm}
        noValidate
        className="mx-auto w-full max-w-4xl space-y-6"
        data-testid="graduation-snap-form"
      >
        <header className="rounded-lg border border-hairline bg-surface p-6 md:p-8">
          <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
            Settings / Graduation Snap
          </p>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <h1 className="text-2xl font-bold text-ink md:text-3xl">졸업스냅 프로젝트</h1>
            <ButtonLink
              href={PUBLIC_PAGE_PATH}
              target="_blank"
              rel="noopener noreferrer"
              variant="secondary"
              size="sm"
              data-testid="graduation-snap-public-link"
            >
              공개 페이지 보기 ↗
            </ButtonLink>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted md:text-base">
            졸업스냅 안내 페이지와 포트폴리오 페이지의 내용을 고칩니다. 비워 둘 수 있는
            칸을 비우면 공개 페이지에서 그 부분이 보이지 않습니다.
          </p>
        </header>

        <FormSection
          eyebrow="Hero"
          title="첫 화면"
          description="포스터와 제목, 인사말, 기간, 신청·문의 링크입니다. 신청 마감일이 지나면(한국 시간 기준 다음 날 0시) 신청 버튼이 '신청 마감'으로 바뀝니다."
        >
          <SingleImageField
            testIdPrefix="graduation-snap-poster"
            label="포스터"
            hint="세로 포스터를 권장합니다. 비워 두면 '포스터 준비 중' 자리 표시가 보입니다."
            image={posterImage}
            cover={poster}
            onRemove={() => {
              setPosterImage(null);
              poster.reset("");
            }}
            disabled={isFormDisabled}
          />
          <TextField
            label="페이지 제목"
            value={draft.title}
            onChange={(value) => updateDraft("title", value)}
            maxLength={GRADUATION_SNAP_LIMITS.titleMaxLength}
            disabled={isFormDisabled}
          />
          <TextField
            label="인사말"
            value={draft.intro}
            onChange={(value) => updateDraft("intro", value)}
            maxLength={GRADUATION_SNAP_LIMITS.introMaxLength}
            disabled={isFormDisabled}
            multiline
            hint="줄바꿈은 그대로 보입니다."
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-ink-secondary">
              신청 기간
            </legend>
            <DateRangeFields
              startDate={draft.applyStartDate}
              endDate={draft.applyEndDate}
              onStartDateChange={(value) => updateDraft("applyStartDate", value)}
              onEndDateChange={(value) => updateDraft("applyEndDate", value)}
              disabled={isFormDisabled}
            />
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-ink-secondary">
              촬영 기간
            </legend>
            <DateRangeFields
              startDate={draft.shootStartDate}
              endDate={draft.shootEndDate}
              onStartDateChange={(value) => updateDraft("shootStartDate", value)}
              onEndDateChange={(value) => updateDraft("shootEndDate", value)}
              disabled={isFormDisabled}
            />
          </fieldset>
          <div className="grid gap-4 md:grid-cols-2">
            <TextField
              label="신청 링크"
              type="url"
              value={draft.applyUrl}
              onChange={(value) => updateDraft("applyUrl", value)}
              disabled={isFormDisabled}
              placeholder="https://forms.gle/..."
            />
            <TextField
              label="신청 버튼 문구"
              value={draft.applyButtonLabel}
              onChange={(value) => updateDraft("applyButtonLabel", value)}
              maxLength={GRADUATION_SNAP_LIMITS.applyButtonLabelMaxLength}
              disabled={isFormDisabled}
              hint="페이지의 모든 신청 버튼에 같은 문구가 쓰입니다."
            />
            <TextField
              label="문의 링크"
              type="url"
              value={draft.contactUrl}
              onChange={(value) => updateDraft("contactUrl", value)}
              disabled={isFormDisabled}
              placeholder="https://open.kakao.com/..."
            />
          </div>
        </FormSection>

        <FormSection
          eyebrow="Package"
          title="패키지 안내"
          description="패키지가 하나도 없으면 이 구역을 숨깁니다."
        >
          <PackagesEditor
            items={draft.packages}
            onChange={(value) => updateDraft("packages", value)}
            disabled={isFormDisabled}
          />
        </FormSection>

        <FormSection
          eyebrow="Delivery"
          title="사진 제공 안내"
          description="단계와 A컷/B컷 설명이 모두 비어 있으면 이 구역을 숨깁니다."
        >
          <DeliveryStepsEditor
            items={draft.deliverySteps}
            onChange={(value) => updateDraft("deliverySteps", value)}
            disabled={isFormDisabled}
          />
          <TextField
            label="A컷/B컷 설명 제목 (선택)"
            value={draft.deliveryNoteTitle}
            onChange={(value) => updateDraft("deliveryNoteTitle", value)}
            maxLength={GRADUATION_SNAP_LIMITS.deliveryNoteTitleMaxLength}
            disabled={isFormDisabled}
          />
          <TextField
            label="A컷/B컷 설명 본문 (선택)"
            value={draft.deliveryNoteBody}
            onChange={(value) => updateDraft("deliveryNoteBody", value)}
            maxLength={GRADUATION_SNAP_LIMITS.deliveryNoteBodyMaxLength}
            disabled={isFormDisabled}
            multiline
          />
        </FormSection>

        <FormSection
          eyebrow="Notice"
          title="예약 전 안내"
          description="안내 카드가 하나도 없으면 이 구역을 숨깁니다."
        >
          <TextField
            label="구역 제목"
            value={draft.noticeTitle}
            onChange={(value) => updateDraft("noticeTitle", value)}
            maxLength={GRADUATION_SNAP_LIMITS.noticeTitleMaxLength}
            disabled={isFormDisabled}
          />
          <NoticesEditor
            items={draft.notices}
            onChange={(value) => updateDraft("notices", value)}
            disabled={isFormDisabled}
          />
        </FormSection>

        <FormSection
          eyebrow="Feature"
          title="대표 이미지와 마무리"
          description="대표 이미지를 누르면 포트폴리오 페이지로 이동합니다."
        >
          <SingleImageField
            testIdPrefix="graduation-snap-feature"
            label="대표 이미지"
            hint="비워 두면 자리 표시가 보이고, 그래도 포트폴리오로 이동할 수 있습니다."
            image={featureImage}
            cover={feature}
            onRemove={() => {
              setFeatureImage(null);
              feature.reset("");
            }}
            disabled={isFormDisabled}
          />
          <TextField
            label="작가 표기 (선택)"
            value={draft.credit}
            onChange={(value) => updateDraft("credit", value)}
            maxLength={GRADUATION_SNAP_LIMITS.creditMaxLength}
            disabled={isFormDisabled}
            hint="대표 이미지 아래와 포트폴리오 제목 아래에 '— by … —'로 보입니다."
          />
          <TextField
            label="마무리 제목"
            value={draft.closingTitle}
            onChange={(value) => updateDraft("closingTitle", value)}
            maxLength={GRADUATION_SNAP_LIMITS.closingTitleMaxLength}
            disabled={isFormDisabled}
          />
          <TextField
            label="마무리 문구 (선택)"
            value={draft.closingText}
            onChange={(value) => updateDraft("closingText", value)}
            maxLength={GRADUATION_SNAP_LIMITS.closingTextMaxLength}
            disabled={isFormDisabled}
            multiline
          />
        </FormSection>

        <FormSection
          eyebrow="Portfolio"
          title="포트폴리오 페이지"
          data-testid="graduation-snap-portfolio-editor"
        >
          <TextField
            label="설명 (선택)"
            value={draft.portfolioDescription}
            onChange={(value) => updateDraft("portfolioDescription", value)}
            maxLength={GRADUATION_SNAP_LIMITS.portfolioDescriptionMaxLength}
            disabled={isFormDisabled}
          />
          <TextField
            label="마무리 제목"
            value={draft.portfolioClosingTitle}
            onChange={(value) => updateDraft("portfolioClosingTitle", value)}
            maxLength={GRADUATION_SNAP_LIMITS.portfolioClosingTitleMaxLength}
            disabled={isFormDisabled}
          />
          <PortfolioImagesField field={portfolio} disabled={isFormDisabled} />
        </FormSection>

        {/* 화면 아래에 고정하지 않는다. 토스트가 같은 자리(하단)에 뜨고, 오류 토스트는 저절로
            닫히지 않아 저장 버튼을 가린다. */}
        <div className="flex flex-wrap items-center justify-end gap-3">
          <UploadProgressBar
            progressPercent={uploadProgressPercent}
            label="사진 업로드 진행률"
            className="min-w-48 flex-1"
          />
          <FormSubmitButton
            pending={isSaving}
            data-testid="graduation-snap-save"
            disabled={isFormDisabled}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition hover:bg-primary-active disabled:cursor-not-allowed disabled:bg-hairline-strong"
            idleLabel="저장"
            pendingLabel="저장 중..."
          />
        </div>
      </form>
      {/* 공개 페이지의 금액·기간·신청 링크가 바뀌므로 누가 언제 바꿨는지 보여 준다. */}
      <section className="mx-auto mt-6 w-full max-w-4xl">
        <AuditHistoryPanel
          resourceType="graduation_snap"
          resourceId="default"
          refreshKey={savedCount}
        />
      </section>
    </>
  );
}
