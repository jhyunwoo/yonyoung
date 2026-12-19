import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import HomeHeroSettingsForm from "@/app/(dashboard)/dashboard/settings/site/home-hero-settings-form";
import SiteSettingsForm from "@/app/(dashboard)/dashboard/settings/site/site-settings-form";
import AttachmentManager from "@/app/(dashboard)/_components/attachment-manager";
import AdminReadErrorNotice from "@/app/(dashboard)/_components/admin-read-error";
import { getAdminSiteSettings } from "@/features/dashboard/services/admin-read-service";
import { toHomeHeroTargetOptions } from "@/features/dashboard/settings/home-hero-options";
import {
  listPublicActivities,
  listPublicExhibitions,
} from "@/features/public/services/public-read-service";

export default async function SettingsSitePage() {
  await serverAuthGuard.requirePresidentAccess();
  // 홈 첫 화면 후보는 공개 홈이 실제로 그릴 수 있는 공개 전시·활동이다. 읽지 못하면 빈 목록이 온다.
  const [settingsResult, exhibitions, activities] = await Promise.all([
    getAdminSiteSettings(),
    listPublicExhibitions(),
    listPublicActivities(),
  ]);

  return (
    <div className="space-y-8 px-4 py-6 md:px-8 md:py-8">
      {settingsResult.ok ? (
        <>
          <SiteSettingsForm initialSettings={settingsResult.data} />
          <HomeHeroSettingsForm
            initialType={settingsResult.data.homeHeroType}
            initialTargetId={settingsResult.data.homeHeroTargetId}
            initialExhibitionIds={settingsResult.data.homeHeroExhibitionIds}
            initialItems={settingsResult.data.homeHeroItems}
            exhibitions={toHomeHeroTargetOptions(exhibitions)}
            activities={toHomeHeroTargetOptions(activities)}
          />
        </>
      ) : (
        // 읽기 실패 시 기본값 폼을 보여 주면 저장 한 번에 실제 설정이 예시 값으로 바뀐다.
        <section
          className="mx-auto w-full max-w-4xl rounded-lg border border-hairline bg-surface p-6 md:p-8"
          data-testid="site-settings-load-error"
        >
          <h1 className="text-2xl font-bold text-ink md:text-3xl">기본 설정</h1>
          <AdminReadErrorNotice error={settingsResult.error} />
          <p className="mt-3 text-sm text-ink-muted">
            현재 설정을 불러오지 못해 편집을 막았습니다. 페이지를 새로고침해 다시 시도해
            주세요.
          </p>
        </section>
      )}

      {/* 후원 페이지에 공개되는 자료 (회계 내역, 월간연영회 PDF 등) */}
      <section className="mx-auto w-full max-w-4xl rounded-lg border border-hairline bg-surface p-6 md:p-8">
        <p className="text-xs font-semibold tracking-[0.12em] text-ink-muted uppercase">
          Donate Files
        </p>
        <h2 className="mt-2 text-xl font-bold text-ink md:text-2xl">후원 페이지 자료</h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          후원 페이지에 공개할 회계 자료나 월간연영회 PDF를 첨부할 수 있습니다. 방문자
          누구나 다운로드할 수 있습니다.
        </p>
        <div className="mt-6">
          <AttachmentManager scope="site_donate" />
        </div>
      </section>
    </div>
  );
}
