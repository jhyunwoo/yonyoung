"use client";

import { useState } from "react";
import Link from "next/link";
import type { ApiPageViewStats } from "@yonyoung/contracts";
import { StatTile } from "@/app/(dashboard)/_components/ui/stat-tile";
import { useLiveRefresh } from "@/app/(dashboard)/_components/use-live-refresh";
import { adminResourceApi } from "@/features/dashboard/client/admin-api";

const formatDifference = (current: number, previous: number, unit: string): string => {
  const difference = current - previous;
  if (difference === 0) {
    return `${unit}와 같음`;
  }
  const sign = difference > 0 ? "+" : "-";
  return `${unit}보다 ${sign}${Math.abs(difference).toLocaleString("ko-KR")}`;
};

/** 홈의 방문 수 두 칸. 자세한 통계는 방문 통계 화면에 있다. */
export default function DashboardPageViewsSummary({
  initialStats,
}: {
  initialStats: ApiPageViewStats | null;
}) {
  const [stats, setStats] = useState(initialStats);

  // 갱신이 실패해도 마지막으로 불러온 숫자는 그대로 둔다. 다음 주기에 다시 시도한다.
  useLiveRefresh({
    intervalMs: 10_000,
    load: () => adminResourceApi.getDashboardPageViewStats(),
    onData: setStats,
    onError: () => undefined,
  });

  const tiles = [
    { label: "오늘 방문", unit: "어제", counts: stats?.today },
    { label: "이번 주 방문", unit: "지난주", counts: stats?.thisWeek },
  ];

  return tiles.map(({ label, unit, counts }) => (
    <Link
      key={label}
      href="/dashboard/stats"
      prefetch={false}
      className="group block min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus-ring)"
    >
      <StatTile
        label={label}
        value={counts ? counts.count.toLocaleString("ko-KR") : "-"}
        caption={
          counts
            ? formatDifference(counts.count, counts.prevCount, unit)
            : "방문 수를 불러오지 못했습니다"
        }
        className="h-full transition-colors duration-150 group-hover:bg-canvas-soft motion-reduce:transition-none"
      />
    </Link>
  ));
}
