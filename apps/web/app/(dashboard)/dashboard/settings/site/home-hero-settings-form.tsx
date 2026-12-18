"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  HOME_HERO_EXHIBITION_MAX,
  type ApiHomeHeroType,
} from "@yonyoung/contracts/site-settings";
import { apiUpdateSiteSettingsInputSchema } from "@yonyoung/contracts/schemas";
import FormSubmitButton from "@/app/(dashboard)/_components/form-submit-button";
import { adminResourceApi } from "@/features/dashboard/api/admin-api/resources";
import type { HomeHeroTargetOption } from "@/features/dashboard/settings/home-hero-options";
import { readErrorMessage } from "@/shared/http/read-error-message";
import { useGuardedSubmit } from "@/shared/react/use-guarded-submit";
import { useIsMounted } from "@/shared/react/use-is-mounted";

const ERROR_FALLBACK_MESSAGE =
  "홈 첫 화면 설정 저장 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";

const selectClassName =
  "w-full rounded-lg border border-hairline-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition focus-visible:border-primary focus-visible:shadow-(--shadow-focus) disabled:cursor-not-allowed disabled:opacity-60";

// 졸업스냅 설정의 반복 항목 버튼과 같은 모양이다.
const smallButtonClassName =
  "inline-flex min-h-9 items-center rounded-lg border border-hairline-strong bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50";
const dangerSmallButtonClassName =
  "inline-flex min-h-9 items-center rounded-lg border border-danger-hairline bg-surface px-2.5 text-xs font-semibold text-danger-text transition hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-50";

type HeroChoice = {
  type: ApiHomeHeroType;
  testId: string;
  label: string;
  description: string;
};

const HERO_CHOICES: HeroChoice[] = [
  {
    type: "latest_exhibition",
    testId: "home-hero-type-latest-exhibition",
    label: "최근 전시 (자동)",
    description: "가장 최근 전시를 보여 줍니다. 새 전시를 올리면 저절로 바뀝니다.",
  },
  {
    type: "exhibition",
    testId: "home-hero-type-exhibition",
    label: "특정 전시",
    description: `고른 전시를 보여 줍니다. 여러 개(최대 ${HOME_HERO_EXHIBITION_MAX}개)를 고르면 7초마다 차례로 넘어갑니다.`,
  },
  {
    type: "activity",
    testId: "home-hero-type-activity",
    label: "특정 활동",
    description: "고른 활동 기록 하나를 보여 줍니다.",
  },
  {
    type: "graduation_snap",
    testId: "home-hero-type-graduation-snap",
    label: "졸업스냅 프로젝트",
    description: "졸업스냅 포스터와 신청 안내를 보여 줍니다.",
  },
];

type HomeHeroSettingsFormProps = {
  initialType: ApiHomeHeroType;
  /** 활동일 때 고른 활동 id */
  initialTargetId: string | null;
  /** 전시일 때 고른 전시 id 목록(보여 줄 순서대로) */
  initialExhibitionIds: string[];
  /** 공개 전시 목록(최근 것부터). */
  exhibitions: HomeHeroTargetOption[];
  /** 공개 활동 목록(최근 것부터). */
  activities: HomeHeroTargetOption[];
};

/**
 * 홈 첫 화면(히어로)에 무엇을 보여 줄지 고른다.
 * 기본 설정 폼과 따로 저장한다 — 두 폼이 서로의 값을 덮어쓰지 않도록 각자 자기 칸만 보낸다.
 */
export default function HomeHeroSettingsForm({
  initialType,
  initialTargetId,
  initialExhibitionIds,
  exhibitions,
  activities,
}: HomeHeroSettingsFormProps) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const [heroType, setHeroType] = useState(initialType);
  // 종류를 오가도 고른 대상이 남도록 전시·활동을 따로 기억한다.
  const [exhibitionIds, setExhibitionIds] = useState(
    initialType === "exhibition" ? initialExhibitionIds : [],
  );
  const [activityId, setActivityId] = useState(
    initialType === "activity" ? (initialTargetId ?? "") : "",
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isFormDisabled = !isMounted || isSaving;
  // 저장된 대상이 지워졌거나 비공개가 되면 목록에 없다. 공개 홈은 그동안 그것을 건너뛴다.
  const isActivityMissing =
    activityId !== "" && !activities.some((option) => option.id === activityId);
  const findExhibition = (id: string) => exhibitions.find((option) => option.id === id);
  const hasMissingExhibition = exhibitionIds.some((id) => !findExhibition(id));
  const isExhibitionListFull = exhibitionIds.length >= HOME_HERO_EXHIBITION_MAX;
  const addableExhibitions = exhibitions.filter(
    (option) => !exhibitionIds.includes(option.id),
  );

  const clearMessages = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
  };
  const addExhibition = (id: string) => {
    if (id === "" || exhibitionIds.includes(id) || isExhibitionListFull) {
      return;
    }
    setExhibitionIds([...exhibitionIds, id]);
    clearMessages();
  };
  const moveExhibition = (index: number, delta: -1 | 1) => {
    const next = [...exhibitionIds];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) {
      return;
    }
    next.splice(index + delta, 0, moved);
    setExhibitionIds(next);
    clearMessages();
  };
  const removeExhibition = (index: number) => {
    setExhibitionIds(exhibitionIds.filter((_, itemIndex) => itemIndex !== index));
    clearMessages();
  };

  const handleSubmit = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    const payload = {
      homeHeroType: heroType,
      homeHeroTargetId: heroType === "activity" && activityId !== "" ? activityId : null,
      homeHeroExhibitionIds: heroType === "exhibition" ? exhibitionIds : [],
    };
    const parsed = apiUpdateSiteSettingsInputSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
      return;
    }
    if (heroType === "activity" && isActivityMissing) {
      setErrorMessage("목록에 있는 활동을 골라 주세요.");
      return;
    }
    if (heroType === "exhibition" && hasMissingExhibition) {
      setErrorMessage("목록에서 찾지 못한 전시를 빼 주세요.");
      return;
    }

    setIsSaving(true);
    try {
      await adminResourceApi.updateSiteSettings(payload);
      setSuccessMessage("홈 첫 화면 설정을 저장했습니다.");
      router.refresh();
    } catch (error) {
      setErrorMessage(readErrorMessage(error, ERROR_FALLBACK_MESSAGE));
    } finally {
      setIsSaving(false);
    }
  };
  const submitForm = useGuardedSubmit(handleSubmit);

  return (
    <section
      className="mx-auto w-full max-w-4xl rounded-lg border border-hairline bg-surface p-6 md:p-8"
      data-testid="home-hero-settings"
    >
      <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
        Settings / Home
      </p>
      <h2 className="mt-2 text-xl font-bold text-ink md:text-2xl">홈 첫 화면</h2>
      <p className="mt-3 text-sm leading-relaxed text-ink-muted">
        홈페이지 맨 위 큰 사진 영역에 무엇을 보여 줄지 고릅니다.
      </p>

      {errorMessage ? (
        <p className="mt-4 rounded-lg border border-danger-hairline bg-danger-soft px-4 py-3 text-sm text-danger-text">
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p className="mt-4 rounded-lg border border-success-hairline bg-success-soft px-4 py-3 text-sm text-success-text">
          {successMessage}
        </p>
      ) : null}

      <form onSubmit={submitForm} className="mt-6 space-y-5" noValidate>
        <fieldset className="space-y-2">
          <legend className="sr-only">홈 첫 화면 종류</legend>
          {HERO_CHOICES.map((choice) => (
            <label
              key={choice.type}
              className="flex cursor-pointer items-start gap-3 rounded-lg border border-hairline p-3 transition has-checked:border-primary has-checked:bg-primary-soft"
            >
              <input
                type="radio"
                name="home-hero-type"
                value={choice.type}
                checked={heroType === choice.type}
                onChange={() => {
                  setHeroType(choice.type);
                  clearMessages();
                }}
                disabled={isFormDisabled}
                className="mt-1"
                data-testid={choice.testId}
              />
              <span>
                <span className="block text-sm font-semibold text-ink">
                  {choice.label}
                </span>
                <span className="block text-xs text-ink-muted">{choice.description}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {heroType === "exhibition" ? (
          <div className="flex flex-col gap-2" data-testid="home-hero-exhibitions">
            <span className="text-sm font-semibold text-ink-secondary">
              보여 줄 전시
            </span>
            <span className="text-xs text-ink-muted">
              위에서부터 차례로 보여 줍니다. 최대 {HOME_HERO_EXHIBITION_MAX}개까지 고를 수
              있습니다.
            </span>
            {exhibitionIds.length > 0 ? (
              <ol className="space-y-2">
                {exhibitionIds.map((id, index) => {
                  const option = findExhibition(id);
                  const itemLabel = option ? option.title : `${index + 1}번째 전시`;
                  return (
                    <li
                      key={id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-hairline px-3 py-2"
                      data-testid={`home-hero-exhibition-item-${index}`}
                      data-exhibition-id={id}
                    >
                      <span className="w-5 text-xs tabular-nums text-ink-muted">
                        {index + 1}
                      </span>
                      {option ? (
                        <span className="min-w-0 flex-1 text-sm text-ink">
                          {option.title} · {option.dateLabel}
                        </span>
                      ) : (
                        <span
                          className="min-w-0 flex-1 text-xs text-warning-text"
                          data-testid="home-hero-exhibition-missing"
                        >
                          목록에서 찾지 못한 전시입니다(지워졌을 수 있습니다). 공개 홈은 이
                          전시를 건너뜁니다.
                        </span>
                      )}
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          className={smallButtonClassName}
                          onClick={() => moveExhibition(index, -1)}
                          disabled={isFormDisabled || index === 0}
                          aria-label={`${itemLabel} 위로`}
                          data-testid={`home-hero-exhibition-item-${index}-up`}
                        >
                          위로
                        </button>
                        <button
                          type="button"
                          className={smallButtonClassName}
                          onClick={() => moveExhibition(index, 1)}
                          disabled={isFormDisabled || index === exhibitionIds.length - 1}
                          aria-label={`${itemLabel} 아래로`}
                          data-testid={`home-hero-exhibition-item-${index}-down`}
                        >
                          아래로
                        </button>
                        <button
                          type="button"
                          className={dangerSmallButtonClassName}
                          onClick={() => removeExhibition(index)}
                          disabled={isFormDisabled}
                          aria-label={`${itemLabel} 빼기`}
                          data-testid={`home-hero-exhibition-item-${index}-remove`}
                        >
                          빼기
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : null}
            <label className="flex flex-col gap-2">
              <span className="sr-only">전시 추가</span>
              <select
                value=""
                onChange={(event) => addExhibition(event.target.value)}
                disabled={isFormDisabled || isExhibitionListFull}
                className={selectClassName}
                data-testid="home-hero-exhibition-add"
              >
                <option value="">
                  {isExhibitionListFull
                    ? `최대 ${HOME_HERO_EXHIBITION_MAX}개까지 고를 수 있습니다`
                    : "전시를 추가하세요"}
                </option>
                {addableExhibitions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.title} · {option.dateLabel}
                  </option>
                ))}
              </select>
            </label>
            {exhibitions.length === 0 ? (
              <span className="text-xs text-ink-muted">
                고를 수 있는 공개 전시가 없습니다.
              </span>
            ) : null}
          </div>
        ) : null}

        {heroType === "activity" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-secondary">보여 줄 활동</span>
            <select
              value={isActivityMissing ? "" : activityId}
              onChange={(event) => setActivityId(event.target.value)}
              disabled={isFormDisabled}
              className={selectClassName}
              data-testid="home-hero-target"
            >
              <option value="">활동을 고르세요</option>
              {activities.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title} · {option.dateLabel}
                </option>
              ))}
            </select>
            {activities.length === 0 ? (
              <span className="text-xs text-ink-muted">
                고를 수 있는 공개 활동이 없습니다.
              </span>
            ) : null}
            {isActivityMissing ? (
              <span
                className="text-xs text-warning-text"
                data-testid="home-hero-target-missing"
              >
                저장된 활동을 목록에서 찾지 못했습니다(지워졌을 수 있습니다). 지금 홈에는 최근
                전시가 보입니다.
              </span>
            ) : null}
          </label>
        ) : null}

        <div className="flex justify-end">
          <FormSubmitButton
            pending={isSaving}
            data-testid="home-hero-save"
            disabled={isFormDisabled}
            className="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary transition hover:bg-primary-active disabled:cursor-not-allowed disabled:bg-hairline-strong"
            idleLabel="저장"
            pendingLabel="저장 중..."
          />
        </div>
      </form>
    </section>
  );
}
