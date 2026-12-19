import { redirect } from "next/navigation";
import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import {
  resolveGenerationOptionFromRouteName,
  type DashboardGenerationOption,
} from "@/features/dashboard/model/generation-options";
import { getAccessibleDashboardGenerationOptions } from "@/features/dashboard/server/generation-options";

type GenerationRouteParams = Promise<{ generationName: string }>;

export const requireDashboardGeneration = async (
  params: GenerationRouteParams,
): Promise<DashboardGenerationOption> => {
  const { generationName } = await params;
  const session = await serverAuthGuard.requireAdminPageAccess();
  const generationOptions = await getAccessibleDashboardGenerationOptions(session);
  const generation = resolveGenerationOptionFromRouteName(
    generationOptions,
    generationName,
  );

  if (!generation) {
    redirect("/dashboard");
  }

  return generation;
};
