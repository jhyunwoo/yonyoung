import { getAdminPageViewStats } from "@/features/dashboard/server/admin-read-service";
import DashboardPageViewsSummary from "@/app/(dashboard)/_components/dashboard-page-views-client";

export default async function DashboardPageViews() {
  const result = await getAdminPageViewStats();
  return <DashboardPageViewsSummary initialStats={result.ok ? result.data : null} />;
}
