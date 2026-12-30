import type { ApiExhibition } from "@yonyoung/contracts";
import { CalendarDays } from "lucide-react";
import Link from "next/link";

import { DashboardPartialReadNotice } from "@/app/(dashboard)/_components/dashboard-partial-read-notice";
import { Badge, type BadgeTone } from "@/app/(dashboard)/_components/ui/badge";
import { ButtonLink } from "@/app/(dashboard)/_components/ui/button-link";
import { Card, CardHeader } from "@/app/(dashboard)/_components/ui/card";
import { EmptyState } from "@/app/(dashboard)/_components/ui/empty-state";
import {
  buildScheduleItems,
  formatSchedulePeriod,
  formatScheduleTiming,
  type ScheduleItem,
} from "@/features/dashboard/model/dashboard-schedule";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";
import {
  type AdminReadResult,
  getPublishedGraduationSnap,
  getPublishedRecruitingPlan,
} from "@/features/dashboard/server/admin-read-service";

/** 마감이 이만큼 남으면 배지 색으로도 알린다. */
const CLOSING_SOON_DAYS = 3;

const timingTone = ({ isOngoing, daysLeft }: ScheduleItem): BadgeTone => {
  if (!isOngoing) {
    return "neutral";
  }
  return daysLeft <= CLOSING_SOON_DAYS ? "warning" : "primary";
};

export default async function DashboardSchedule({
  exhibitionsRequest,
  generationsRequest,
  canManageSettings,
  nowMs,
}: {
  exhibitionsRequest: Promise<AdminReadResult<ApiExhibition[]>>;
  /** 읽지 못했으면 null. 그때 전시는 누구나 열 수 있는 공개 페이지로 연결한다. */
  generationsRequest: Promise<DashboardGenerationOption[] | null>;
  canManageSettings: boolean;
  nowMs: number;
}) {
  const [recruitingPlan, graduationSnap, exhibitions, generations] = await Promise.all([
    getPublishedRecruitingPlan(),
    getPublishedGraduationSnap(),
    exhibitionsRequest,
    generationsRequest,
  ]);

  const items = buildScheduleItems({
    recruitingPlan: recruitingPlan.ok ? recruitingPlan.data : null,
    graduationSnap: graduationSnap.ok ? graduationSnap.data : null,
    exhibitions: exhibitions.ok ? exhibitions.data : [],
    generations: generations ?? [],
    canManageSettings,
    nowMs,
  });
  const failedLabels = [
    recruitingPlan.ok ? null : "모집",
    graduationSnap.ok ? null : "졸업스냅",
    exhibitions.ok ? null : "전시",
  ].filter((label) => label !== null);

  return (
    <Card data-testid="dashboard-schedule" className="flex h-full min-w-0 flex-col">
      <CardHeader title="기간이 있는 일" />

      {failedLabels.length > 0 && (
        <DashboardPartialReadNotice>
          {`${failedLabels.join("·")} 일정을 불러오지 못했습니다.`}
        </DashboardPartialReadNotice>
      )}

      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-hairline">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                prefetch={false}
                className="-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-md px-2 py-3 transition-colors duration-150 hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-(--focus-ring) motion-reduce:transition-none"
              >
                <span className="min-w-0">
                  <span className="line-clamp-2 text-body-sm font-semibold break-keep text-ink wrap-anywhere">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block text-caption text-ink-muted tabular-nums">
                    {item.kind === "exhibition" && "전시 · "}
                    {formatSchedulePeriod(item)}
                  </span>
                </span>
                <Badge tone={timingTone(item)} className="shrink-0 tabular-nums">
                  {formatScheduleTiming(item)}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {items.length === 0 && failedLabels.length === 0 && (
        <EmptyState
          className="mt-4 flex-1 justify-center"
          Icon={CalendarDays}
          accent="sky"
          title="진행 중이거나 예정된 일이 없습니다"
          description="모집, 졸업스냅 신청, 전시 기간이 정해지면 여기에 보입니다."
          action={
            canManageSettings ? (
              <ButtonLink href="/dashboard/settings/recruiting" prefetch={false}>
                모집 계획 세우기
              </ButtonLink>
            ) : undefined
          }
        />
      )}
    </Card>
  );
}
