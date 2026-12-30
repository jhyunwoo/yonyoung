import type { ApiExhibition, ApiRecruitingPlan } from "@yonyoung/contracts";
import type { ApiGraduationSnap } from "@yonyoung/contracts/graduation-snap";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";
import {
  daysBetweenInclusive,
  isValidDate,
  kstToday,
} from "@/features/dashboard/model/stats-range";

/** 대시보드 홈의 "기간이 있는 일". 날짜는 모두 한국 날짜(`YYYY-MM-DD`)로 센다. */
const MAX_SCHEDULE_ITEMS = 5;

export type ScheduleItem = {
  key: string;
  kind: "recruiting" | "graduation-snap" | "exhibition";
  title: string;
  href: string;
  startDate: string;
  endDate: string;
  isOngoing: boolean;
  /** 진행 중이면 마지막 날까지, 예정이면 시작하는 날까지 남은 일수. */
  daysLeft: number;
};

type ScheduleInput = {
  recruitingPlan: Pick<
    ApiRecruitingPlan,
    "recruitmentStartAt" | "recruitmentEndAt"
  > | null;
  graduationSnap: Pick<
    ApiGraduationSnap,
    "applyStartDate" | "applyEndDate" | "version"
  > | null;
  exhibitions: readonly Pick<
    ApiExhibition,
    "id" | "title" | "startDate" | "endDate" | "generationId"
  >[];
  /** 지금 사용자가 열 수 있는 기수. */
  generations: readonly Pick<DashboardGenerationOption, "id" | "path">[];
  canManageSettings: boolean;
  nowMs: number;
};

type SchedulePeriod = Omit<ScheduleItem, "daysLeft">;

const compareDate = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

export const buildScheduleItems = ({
  recruitingPlan,
  graduationSnap,
  exhibitions,
  generations,
  canManageSettings,
  nowMs,
}: ScheduleInput): ScheduleItem[] => {
  const today = kstToday(nowMs);
  const periods: SchedulePeriod[] = [];

  // 모집만 시각까지 정한다. 마지막 날이라도 정한 시각이 지나면 끝난 것이다.
  if (recruitingPlan && nowMs <= recruitingPlan.recruitmentEndAt) {
    periods.push({
      key: "recruiting",
      kind: "recruiting",
      title: "신입 모집",
      href: canManageSettings ? "/dashboard/settings/recruiting" : "/about/recruiting",
      startDate: kstToday(recruitingPlan.recruitmentStartAt),
      endDate: kstToday(recruitingPlan.recruitmentEndAt),
      isOngoing: nowMs >= recruitingPlan.recruitmentStartAt,
    });
  }

  // 버전 0은 저장한 적이 없다는 뜻이고, 그때의 날짜는 예시라 실제 일정이 아니다.
  if (
    graduationSnap &&
    graduationSnap.version > 0 &&
    isValidDate(graduationSnap.applyStartDate) &&
    isValidDate(graduationSnap.applyEndDate)
  ) {
    periods.push({
      key: "graduation-snap",
      kind: "graduation-snap",
      title: "졸업스냅 신청",
      href: canManageSettings
        ? "/dashboard/settings/graduation-snap"
        : "/about/graduation-snap",
      startDate: graduationSnap.applyStartDate,
      endDate: graduationSnap.applyEndDate,
      isOngoing: graduationSnap.applyStartDate <= today,
    });
  }

  const generationPathById = new Map(generations.map(({ id, path }) => [id, path]));
  for (const exhibition of exhibitions) {
    const generationPath = generationPathById.get(exhibition.generationId);
    const startDate = kstToday(exhibition.startDate);
    periods.push({
      key: `exhibition-${exhibition.id}`,
      kind: "exhibition",
      title: exhibition.title,
      href:
        generationPath === undefined
          ? `/archive/exhibitions/${exhibition.id}`
          : `${generationPath}/exhibitions/${exhibition.id}`,
      startDate,
      endDate: kstToday(exhibition.endDate),
      isOngoing: startDate <= today,
    });
  }

  return periods
    .filter((period) => period.endDate >= today)
    .sort((left, right) => {
      if (left.isOngoing !== right.isOngoing) {
        return left.isOngoing ? -1 : 1;
      }
      return left.isOngoing
        ? compareDate(left.endDate, right.endDate)
        : compareDate(left.startDate, right.startDate);
    })
    .slice(0, MAX_SCHEDULE_ITEMS)
    .map((period) => ({
      ...period,
      daysLeft:
        daysBetweenInclusive(
          today,
          period.isOngoing ? period.endDate : period.startDate,
        ) - 1,
    }));
};

export const formatScheduleTiming = ({
  isOngoing,
  daysLeft,
}: Pick<ScheduleItem, "isOngoing" | "daysLeft">): string => {
  if (isOngoing) {
    return daysLeft === 0 ? "오늘 마감" : `${daysLeft}일 남음`;
  }
  return daysLeft === 0 ? "오늘 시작" : `${daysLeft}일 뒤 시작`;
};

const formatMonthDay = (date: string): string => {
  const [, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일`;
};

export const formatSchedulePeriod = ({
  startDate,
  endDate,
}: Pick<ScheduleItem, "startDate" | "endDate">): string =>
  startDate === endDate
    ? formatMonthDay(startDate)
    : `${formatMonthDay(startDate)} - ${formatMonthDay(endDate)}`;
