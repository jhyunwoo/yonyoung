import { getAdminDashboardStats } from "@/features/dashboard/server/admin-read-service";
import R2StorageUsageCard, {
  R2StorageUsageSummary,
} from "@/app/(dashboard)/_components/r2-storage-usage-card";

const readStorageUsageProps = async () => {
  const result = await getAdminDashboardStats();
  return {
    stats: result.ok ? result.data : null,
    error: result.ok ? null : result.error,
  };
};

export default async function DashboardR2StorageUsage() {
  return <R2StorageUsageCard {...await readStorageUsageProps()} />;
}

export async function DashboardR2StorageSummary() {
  return <R2StorageUsageSummary {...await readStorageUsageProps()} />;
}
