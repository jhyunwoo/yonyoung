"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ApiHomeHeroType } from "@yonyoung/contracts/site-settings";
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
    description: "고른 전시 하나를 계속 보여 줍니다.",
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
  initialTargetId: string | null;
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
  exhibitions,
  activities,
}: HomeHeroSettingsFormProps) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const [heroType, setHeroType] = useState(initialType);
  // 종류를 오가도 고른 대상이 남도록 전시·활동을 따로 기억한다.
  const [exhibitionId, setExhibitionId] = useState(
    initialType === "exhibition" ? (initialTargetId ?? "") : "",
  );
  const [activityId, setActivityId] = useState(
    initialType === "activity" ? (initialTargetId ?? "") : "",
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isFormDisabled = !isMounted || isSaving;
  const targetId =
    heroType === "exhibition" ? exhibitionId : heroType === "activity" ? activityId : "";
  const targetOptions =
    heroType === "exhibition" ? exhibitions : heroType === "activity" ? activities : [];
  const targetNoun = heroType === "exhibition" ? "전시" : "활동";
  // 받침에 따라 조사가 달라진다(전시를/활동을, 전시가/활동이).
  const targetObject = heroType === "exhibition" ? "전시를" : "활동을";
  const targetSubject = heroType === "exhibition" ? "전시가" : "활동이";
  // 저장된 대상이 지워졌거나 비공개가 되면 목록에 없다. 공개 홈은 그동안 최근 전시를 보여 준다.
  const isTargetMissing =
    targetId !== "" && !targetOptions.some((option) => option.id === targetId);

  const handleSubmit = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    const payload = {
      homeHeroType: heroType,
      homeHeroTargetId: targetId === "" ? null : targetId,
    };
    const parsed = apiUpdateSiteSettingsInputSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
      return;
    }
    if (isTargetMissing) {
      setErrorMessage(`목록에 있는 ${targetObject} 골라 주세요.`);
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
                  setErrorMessage(null);
                  setSuccessMessage(null);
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

        {heroType === "exhibition" || heroType === "activity" ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-semibold text-ink-secondary">
              보여 줄 {targetNoun}
            </span>
            <select
              value={isTargetMissing ? "" : targetId}
              onChange={(event) =>
                heroType === "exhibition"
                  ? setExhibitionId(event.target.value)
                  : setActivityId(event.target.value)
              }
              disabled={isFormDisabled}
              className={selectClassName}
              data-testid="home-hero-target"
            >
              <option value="">{targetObject} 고르세요</option>
              {targetOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title} · {option.dateLabel}
                </option>
              ))}
            </select>
            {targetOptions.length === 0 ? (
              <span className="text-xs text-ink-muted">
                고를 수 있는 공개 {targetSubject} 없습니다.
              </span>
            ) : null}
            {isTargetMissing ? (
              <span
                className="text-xs text-warning-text"
                data-testid="home-hero-target-missing"
              >
                저장된 {targetObject} 목록에서 찾지 못했습니다(지워졌을 수 있습니다). 지금
                홈에는 최근 전시가 보입니다.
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
