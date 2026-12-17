import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import GraduationSnapSettingsForm from "@/app/(dashboard)/dashboard/settings/graduation-snap/graduation-snap-settings-form";
import AdminReadErrorNotice from "@/app/(dashboard)/_components/admin-read-error";
import { getAdminGraduationSnap } from "@/features/dashboard/services/admin-read-service";

export default async function SettingsGraduationSnapPage() {
  await serverAuthGuard.requirePresidentAccess();
  const snapResult = await getAdminGraduationSnap();

  return (
    <div className="px-4 py-6 md:px-8 md:py-8">
      {snapResult.ok ? (
        <GraduationSnapSettingsForm initialSnap={snapResult.data} />
      ) : (
        // 읽기 실패 시 기본값 폼을 보여 주면 저장 한 번에 실제 내용이 지워진다.
        <section
          className="mx-auto w-full max-w-4xl rounded-lg border border-hairline bg-surface p-6 md:p-8"
          data-testid="graduation-snap-load-error"
        >
          <h1 className="text-2xl font-bold text-ink md:text-3xl">졸업스냅 프로젝트</h1>
          <AdminReadErrorNotice error={snapResult.error} />
          <p className="mt-3 text-sm text-ink-muted">
            현재 졸업스냅 내용을 불러오지 못해 편집을 막았습니다. 페이지를 새로고침해 다시
            시도해 주세요.
          </p>
        </section>
      )}
    </div>
  );
}
