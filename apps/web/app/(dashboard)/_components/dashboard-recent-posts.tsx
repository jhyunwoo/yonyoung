import type { ApiExhibition } from "@yonyoung/contracts";
import { FileText } from "lucide-react";
import Link from "next/link";

import { DashboardPartialReadNotice } from "@/app/(dashboard)/_components/dashboard-partial-read-notice";
import { Badge } from "@/app/(dashboard)/_components/ui/badge";
import { Card, CardHeader } from "@/app/(dashboard)/_components/ui/card";
import { EmptyState } from "@/app/(dashboard)/_components/ui/empty-state";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";
import {
  buildRecentPosts,
  formatRecentDay,
} from "@/features/dashboard/model/recent-posts";
import {
  type AdminReadResult,
  listAdminActivities,
} from "@/features/dashboard/server/admin-read-service";

const readFailureMessage = (
  generationsOk: boolean,
  activitiesOk: boolean,
  exhibitionsOk: boolean,
): string | null => {
  // 기수를 모르면 어떤 글을 열 수 있는지 알 수 없어 글도 보여 주지 못한다.
  if (!generationsOk) {
    return "기수 목록을 불러오지 못했습니다.";
  }
  if (activitiesOk && exhibitionsOk) {
    return null;
  }
  if (exhibitionsOk) {
    return "활동을 불러오지 못했습니다.";
  }
  return activitiesOk
    ? "전시를 불러오지 못했습니다."
    : "활동과 전시를 불러오지 못했습니다.";
};

export default async function DashboardRecentPosts({
  exhibitionsRequest,
  generationsRequest,
  canCreatePosts,
  nowMs,
}: {
  exhibitionsRequest: Promise<AdminReadResult<ApiExhibition[]>>;
  /** 읽지 못했으면 null. */
  generationsRequest: Promise<DashboardGenerationOption[] | null>;
  canCreatePosts: boolean;
  nowMs: number;
}) {
  const [activities, exhibitions, generations] = await Promise.all([
    listAdminActivities(),
    exhibitionsRequest,
    generationsRequest,
  ]);

  const posts = buildRecentPosts({
    activities: activities.ok ? activities.data : [],
    exhibitions: exhibitions.ok ? exhibitions.data : [],
    generations: generations ?? [],
  });
  const failureMessage = readFailureMessage(
    generations !== null,
    activities.ok,
    exhibitions.ok,
  );

  return (
    <Card data-testid="dashboard-recent-posts" className="flex h-full min-w-0 flex-col">
      <CardHeader title="최근 글과 수정" />

      {failureMessage !== null && (
        <DashboardPartialReadNotice>{failureMessage}</DashboardPartialReadNotice>
      )}

      {posts.length > 0 && (
        <ul className="mt-3 divide-y divide-hairline">
          {posts.map((post) => (
            <li key={post.key}>
              <Link
                href={post.href}
                prefetch={false}
                className="-mx-2 flex min-h-11 items-start gap-3 rounded-md px-2 py-3 transition-colors duration-150 hover:bg-canvas-soft focus-visible:outline-2 focus-visible:outline-(--focus-ring) motion-reduce:transition-none"
              >
                <Badge className="shrink-0">
                  {post.kind === "activity" ? "활동" : "전시"}
                </Badge>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-body-sm font-semibold break-keep text-ink wrap-anywhere">
                    {post.title}
                  </span>
                  <span className="mt-0.5 block text-caption text-ink-muted wrap-anywhere">
                    {[
                      post.isNew ? "새 글" : "수정",
                      post.generationName,
                      post.actorName,
                      formatRecentDay(post.updatedAt, nowMs),
                    ]
                      .filter((part) => part !== null)
                      .join(" · ")}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {posts.length === 0 && failureMessage === null && (
        <EmptyState
          className="mt-4 flex-1 justify-center"
          Icon={FileText}
          accent="teal"
          title={
            generations?.length === 0
              ? "볼 수 있는 기수가 없습니다"
              : "아직 올린 글이 없습니다"
          }
          description={
            generations?.length !== 0 && canCreatePosts
              ? "위의 활동 올리기나 전시 올리기로 첫 글을 올려 보세요."
              : "소속 기수에 활동이나 전시가 올라오면 여기에 보입니다."
          }
        />
      )}
    </Card>
  );
}
