import { headers } from "next/headers";
import { ExternalLink } from "lucide-react";
import { Suspense } from "react";

import DashboardCreatePostActions from "@/app/(dashboard)/_components/dashboard-create-post-actions";
import DashboardLinktreeOverview from "@/app/(dashboard)/_components/dashboard-linktree-overview";
import DashboardPageViews from "@/app/(dashboard)/_components/dashboard-page-views";
import { DashboardR2StorageSummary } from "@/app/(dashboard)/_components/dashboard-r2-storage-usage";
import DashboardRecentPosts from "@/app/(dashboard)/_components/dashboard-recent-posts";
import DashboardRuntimeMeta from "@/app/(dashboard)/_components/dashboard-runtime-meta";
import DashboardSchedule from "@/app/(dashboard)/_components/dashboard-schedule";
import { Card } from "@/app/(dashboard)/_components/ui/card";
import { PageContainer } from "@/app/(dashboard)/_components/ui/layout-parts";
import { PageHeader } from "@/app/(dashboard)/_components/ui/page-header";
import { CardSkeleton } from "@/app/(dashboard)/_components/ui/skeletons";
import { buildButtonClass } from "@/app/(dashboard)/_components/ui/button-styles";
import {
  type AuthSession,
  canManageGenerations,
  isAdminSession,
} from "@/features/auth/model/auth-shared";
import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import type { DashboardGenerationOption } from "@/features/dashboard/model/generation-options";
import { listAdminExhibitions } from "@/features/dashboard/server/admin-read-service";
import { hasGenerationsReadFailed } from "@/features/dashboard/server/generation-fetcher";
import { getAccessibleDashboardGenerationOptions } from "@/features/dashboard/server/generation-options";
import { readClientIp } from "@/server/http/client-ip-headers";
import { Skeleton } from "@/components/ui/skeleton";

const YEONYOUNG_NAS_URL = "https://165.132.176.27:8080";

const ListCardSkeleton = () => (
  <Card>
    <Skeleton className="h-5 w-32" />
    <div className="mt-4 grid gap-3">
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  </Card>
);

const CreatePostActions = async ({
  generationsRequest,
  canManageGenerations: canManage,
}: {
  generationsRequest: Promise<DashboardGenerationOption[] | null>;
  canManageGenerations: boolean;
}) => {
  const generations = await generationsRequest;
  return (
    <DashboardCreatePostActions
      generations={generations?.map(({ id, name, path }) => ({ id, name, path })) ?? null}
      canManageGenerations={canManage}
    />
  );
};

/** 홈은 "기수가 없음"과 "읽지 못함"을 다르게 안내하므로 읽지 못했으면 null로 알린다. */
const readGenerationOptions = async (
  session: AuthSession,
): Promise<DashboardGenerationOption[] | null> =>
  (await hasGenerationsReadFailed())
    ? null
    : getAccessibleDashboardGenerationOptions(session);

export default async function DashboardPage() {
  const session = await serverAuthGuard.requireAdminPageAccess();

  const clientIp = readClientIp(await headers()) ?? "";

  const isInternalNetwork =
    process.env.NODE_ENV === "development" || clientIp.startsWith("165.132.");

  const canCreatePosts = isAdminSession(session);
  const isLeadership = canManageGenerations(session);
  // 요청마다 그리는 화면이라 요청 시각을 읽는 것이 맞다. 두 목록이 같은 오늘을 쓰게 한 번만 읽는다.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  const generationsRequest = readGenerationOptions(session);
  const exhibitionsRequest = listAdminExhibitions();

  return (
    <PageContainer>
      <PageHeader
        title="연영회에 오신 것을 환영합니다."
        description="왼쪽 메뉴에서 관리할 기수를 선택하면 활동, 전시 관리를 바로 시작할 수 있습니다."
        actions={
          <div className="flex min-w-0 flex-col items-start gap-1.5 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              {canCreatePosts && (
                <Suspense fallback={<Skeleton className="h-11 w-60 md:h-9" />}>
                  <CreatePostActions
                    generationsRequest={generationsRequest}
                    canManageGenerations={isLeadership}
                  />
                </Suspense>
              )}
              {isInternalNetwork ? (
                <a
                  href={YEONYOUNG_NAS_URL}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={buildButtonClass({ variant: "secondary" })}
                >
                  연영나스 열기
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  data-testid="dashboard-nas-internal-only-button"
                  className={buildButtonClass({ variant: "secondary" })}
                >
                  연영나스 열기
                </button>
              )}
            </div>
            {!isInternalNetwork && (
              <span className="text-caption text-ink-muted">
                연세대학교 내부망(165.132.x.x)에서만 접속할 수 있습니다. VPN을 사용해
                주세요.
              </span>
            )}
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<ListCardSkeleton />}>
          <DashboardSchedule
            exhibitionsRequest={exhibitionsRequest}
            generationsRequest={generationsRequest}
            canManageSettings={isLeadership}
            nowMs={nowMs}
          />
        </Suspense>
        <Suspense fallback={<ListCardSkeleton />}>
          <DashboardRecentPosts
            exhibitionsRequest={exhibitionsRequest}
            generationsRequest={generationsRequest}
            canCreatePosts={canCreatePosts}
            nowMs={nowMs}
          />
        </Suspense>
      </div>

      {/* 역할에 따라 칸 수가 달라도 한 줄을 고르게 나눈다. */}
      <div className="grid grid-cols-2 gap-4 sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none">
        <Suspense
          fallback={
            <>
              <CardSkeleton />
              <CardSkeleton />
            </>
          }
        >
          <DashboardPageViews />
        </Suspense>
        {canCreatePosts && (
          <Suspense fallback={<CardSkeleton className="col-span-2 sm:col-span-1" />}>
            <DashboardR2StorageSummary />
          </Suspense>
        )}
      </div>

      <Suspense
        fallback={
          <Card>
            <Skeleton className="h-5 w-32" />
            <Skeleton className="mt-3 h-3 w-full max-w-xs" />
            <div className="mt-4 grid gap-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          </Card>
        }
      >
        <DashboardLinktreeOverview />
      </Suspense>

      <DashboardRuntimeMeta />
    </PageContainer>
  );
}
