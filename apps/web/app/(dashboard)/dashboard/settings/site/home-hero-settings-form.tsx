"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  HOME_HERO_ITEM_MAX,
  homeHeroItemKey,
  type ApiHomeHeroItem,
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

/** 이 폼이 저장하는 종류. 옛 종류(exhibition·activity·graduation_snap)는 직접 고르기로 옮겨 보여 준다. */
type FormHeroType = Extract<ApiHomeHeroType, "latest_exhibition" | "custom">;

type HeroChoice = {
  type: FormHeroType;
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
    type: "custom",
    testId: "home-hero-type-custom",
    label: "직접 고르기",
    description: `전시·활동·졸업스냅을 섞어 최대 ${HOME_HERO_ITEM_MAX}개까지 고릅니다. 여러 개면 7초마다 차례로 넘어갑니다.`,
  },
];

const ITEM_KIND_LABELS: Record<ApiHomeHeroItem["type"], string> = {
  exhibition: "전시",
  activity: "활동",
  graduation_snap: "졸업스냅",
};

const GRADUATION_SNAP_TITLE = "졸업스냅 프로젝트";

/** 추가 select 의 값(`homeHeroItemKey`)을 항목으로 되돌린다. */
const parseItemKey = (key: string): ApiHomeHeroItem | null => {
  if (key === "graduation_snap") {
    return { type: "graduation_snap" };
  }
  const [type, ...rest] = key.split(":");
  const id = rest.join(":");
  if ((type === "exhibition" || type === "activity") && id !== "") {
    return { type, id };
  }
  return null;
};

/**
 * 저장된 설정을 직접 고르기 목록으로 옮긴다. 옛 종류는 그 내용을 목록으로 미리 채우고,
 * 최근 전시(자동)는 빈 목록이다.
 */
const toInitialItems = (
  type: ApiHomeHeroType,
  targetId: string | null,
  exhibitionIds: string[],
  items: ApiHomeHeroItem[],
): ApiHomeHeroItem[] => {
  switch (type) {
    case "custom":
      return items;
    case "exhibition":
      return exhibitionIds.map((id) => ({ type: "exhibition", id }));
    case "activity":
      return targetId ? [{ type: "activity", id: targetId }] : [];
    case "graduation_snap":
      return [{ type: "graduation_snap" }];
    case "latest_exhibition":
      return [];
  }
};

type HomeHeroSettingsFormProps = {
  initialType: ApiHomeHeroType;
  /** 옛 종류 activity 일 때 고른 활동 id */
  initialTargetId: string | null;
  /** 옛 종류 exhibition 일 때 고른 전시 id 목록(보여 줄 순서대로) */
  initialExhibitionIds: string[];
  /** custom 일 때 고른 목록(보여 줄 순서대로) */
  initialItems: ApiHomeHeroItem[];
  /** 공개 전시 목록(최근 것부터). */
  exhibitions: HomeHeroTargetOption[];
  /** 공개 활동 목록(최근 것부터). */
  activities: HomeHeroTargetOption[];
};

/**
 * 홈 첫 화면(히어로)에 무엇을 보여 줄지 고른다. 최근 전시(자동)이거나, 전시·활동·졸업스냅을
 * 섞어 직접 고른 목록이다.
 * 기본 설정 폼과 따로 저장한다 — 두 폼이 서로의 값을 덮어쓰지 않도록 각자 자기 칸만 보낸다.
 */
export default function HomeHeroSettingsForm({
  initialType,
  initialTargetId,
  initialExhibitionIds,
  initialItems,
  exhibitions,
  activities,
}: HomeHeroSettingsFormProps) {
  const router = useRouter();
  const isMounted = useIsMounted();
  const isLegacyType =
    initialType === "exhibition" ||
    initialType === "activity" ||
    initialType === "graduation_snap";
  const [heroType, setHeroType] = useState<FormHeroType>(
    initialType === "latest_exhibition" ? "latest_exhibition" : "custom",
  );
  // 종류를 오가도 고른 목록이 남는다.
  const [items, setItems] = useState(() =>
    toInitialItems(initialType, initialTargetId, initialExhibitionIds, initialItems),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isFormDisabled = !isMounted || isSaving;
  // 저장된 전시·활동이 지워졌거나 비공개가 되면 목록에 없다. 공개 홈은 그동안 그것을 건너뛴다.
  const findOption = (item: ApiHomeHeroItem): HomeHeroTargetOption | undefined => {
    switch (item.type) {
      case "exhibition":
        return exhibitions.find((option) => option.id === item.id);
      case "activity":
        return activities.find((option) => option.id === item.id);
      case "graduation_snap":
        return { id: item.type, title: GRADUATION_SNAP_TITLE, dateLabel: "" };
    }
  };
  const hasMissingItem = items.some((item) => !findOption(item));
  const isListFull = items.length >= HOME_HERO_ITEM_MAX;
  const chosenKeys = new Set(items.map(homeHeroItemKey));
  const addableExhibitions = exhibitions.filter(
    (option) => !chosenKeys.has(homeHeroItemKey({ type: "exhibition", id: option.id })),
  );
  const addableActivities = activities.filter(
    (option) => !chosenKeys.has(homeHeroItemKey({ type: "activity", id: option.id })),
  );
  const canAddGraduationSnap = !chosenKeys.has("graduation_snap");

  const clearMessages = () => {
    setErrorMessage(null);
    setSuccessMessage(null);
  };
  const addItem = (key: string) => {
    const item = parseItemKey(key);
    if (!item || chosenKeys.has(homeHeroItemKey(item)) || isListFull) {
      return;
    }
    setItems([...items, item]);
    clearMessages();
  };
  const moveItem = (index: number, delta: -1 | 1) => {
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) {
      return;
    }
    next.splice(index + delta, 0, moved);
    setItems(next);
    clearMessages();
  };
  const removeItem = (index: number) => {
    setItems(items.filter((_, itemIndex) => itemIndex !== index));
    clearMessages();
  };

  const handleSubmit = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    // 옛 종류의 칸(대상·전시 목록)은 비워 보낸다. 서버도 custom 이 아니면 목록을 비운다.
    const payload = {
      homeHeroType: heroType,
      homeHeroTargetId: null,
      homeHeroExhibitionIds: [],
      homeHeroItems: heroType === "custom" ? items : [],
    };
    const parsed = apiUpdateSiteSettingsInputSchema.safeParse(payload);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "입력값을 확인해 주세요.");
      return;
    }
    if (heroType === "custom" && hasMissingItem) {
      setErrorMessage("목록에서 찾지 못한 항목을 빼 주세요.");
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

        {heroType === "custom" ? (
          <div className="flex flex-col gap-2" data-testid="home-hero-items">
            <span className="text-sm font-semibold text-ink-secondary">보여 줄 것</span>
            <span className="text-xs text-ink-muted">
              위에서부터 차례로 보여 줍니다. 전시·활동·졸업스냅을 섞어 최대{" "}
              {HOME_HERO_ITEM_MAX}개까지 고를 수 있습니다.
            </span>
            {isLegacyType ? (
              <span
                className="text-xs text-ink-muted"
                data-testid="home-hero-legacy-notice"
              >
                예전 방식으로 저장된 설정을 이 목록으로 옮겨 보여 줍니다. 저장하면 직접
                고르기로 저장됩니다.
              </span>
            ) : null}
            {items.length > 0 ? (
              <ol className="space-y-2">
                {items.map((item, index) => {
                  const option = findOption(item);
                  const kindLabel = ITEM_KIND_LABELS[item.type];
                  const itemLabel = option
                    ? option.title
                    : `${index + 1}번째 ${kindLabel}`;
                  return (
                    <li
                      key={homeHeroItemKey(item)}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-hairline px-3 py-2"
                      data-testid={`home-hero-item-${index}`}
                      data-item-key={homeHeroItemKey(item)}
                    >
                      <span className="w-5 text-xs tabular-nums text-ink-muted">
                        {index + 1}
                      </span>
                      <span
                        className="shrink-0 rounded border border-hairline px-1.5 py-0.5 text-xs font-semibold text-ink-secondary"
                        data-testid={`home-hero-item-${index}-kind`}
                      >
                        {kindLabel}
                      </span>
                      {option ? (
                        <span className="min-w-0 flex-1 text-sm text-ink">
                          {option.dateLabel
                            ? `${option.title} · ${option.dateLabel}`
                            : option.title}
                        </span>
                      ) : (
                        <span
                          className="min-w-0 flex-1 text-xs text-warning-text"
                          data-testid="home-hero-item-missing"
                        >
                          목록에서 찾지 못한 {kindLabel}입니다(지워졌거나 비공개일 수
                          있습니다). 공개 홈은 이 항목을 건너뜁니다.
                        </span>
                      )}
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          type="button"
                          className={smallButtonClassName}
                          onClick={() => moveItem(index, -1)}
                          disabled={isFormDisabled || index === 0}
                          aria-label={`${itemLabel} 위로`}
                          data-testid={`home-hero-item-${index}-up`}
                        >
                          위로
                        </button>
                        <button
                          type="button"
                          className={smallButtonClassName}
                          onClick={() => moveItem(index, 1)}
                          disabled={isFormDisabled || index === items.length - 1}
                          aria-label={`${itemLabel} 아래로`}
                          data-testid={`home-hero-item-${index}-down`}
                        >
                          아래로
                        </button>
                        <button
                          type="button"
                          className={dangerSmallButtonClassName}
                          onClick={() => removeItem(index)}
                          disabled={isFormDisabled}
                          aria-label={`${itemLabel} 빼기`}
                          data-testid={`home-hero-item-${index}-remove`}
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
              <span className="sr-only">보여 줄 것 추가</span>
              <select
                value=""
                onChange={(event) => addItem(event.target.value)}
                disabled={isFormDisabled || isListFull}
                className={selectClassName}
                data-testid="home-hero-item-add"
              >
                <option value="">
                  {isListFull
                    ? `최대 ${HOME_HERO_ITEM_MAX}개까지 고를 수 있습니다`
                    : "전시·활동·졸업스냅을 추가하세요"}
                </option>
                {addableExhibitions.length > 0 ? (
                  <optgroup label="전시">
                    {addableExhibitions.map((option) => (
                      <option
                        key={option.id}
                        value={homeHeroItemKey({ type: "exhibition", id: option.id })}
                      >
                        {option.title} · {option.dateLabel}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {addableActivities.length > 0 ? (
                  <optgroup label="활동">
                    {addableActivities.map((option) => (
                      <option
                        key={option.id}
                        value={homeHeroItemKey({ type: "activity", id: option.id })}
                      >
                        {option.title} · {option.dateLabel}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                {canAddGraduationSnap ? (
                  <optgroup label="졸업스냅">
                    <option value={homeHeroItemKey({ type: "graduation_snap" })}>
                      {GRADUATION_SNAP_TITLE}
                    </option>
                  </optgroup>
                ) : null}
              </select>
            </label>
            {exhibitions.length === 0 && activities.length === 0 ? (
              <span className="text-xs text-ink-muted">
                고를 수 있는 공개 전시·활동이 없습니다.
              </span>
            ) : null}
          </div>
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
