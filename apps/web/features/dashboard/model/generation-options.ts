import type { ApiGeneration } from "@yonyoung/contracts";
import {
  buildDashboardGenerationPath,
  isSameGenerationRouteName,
} from "@/features/dashboard/model/dashboard-generation-route";
import { trimToNull } from "@/shared/utils/trim-to-null";

export type DashboardGenerationOption = Pick<
  ApiGeneration,
  "id" | "name" | "sortOrder" | "startDate" | "endDate" | "updatedAt" | "updatedBy"
> & {
  path: string;
};

export const withCurrentUserUpdatedByFallback = (
  generation: Pick<
    ApiGeneration,
    "id" | "name" | "sortOrder" | "startDate" | "endDate" | "updatedAt" | "updatedBy"
  >,
  currentUser: {
    id: string;
    name: string | null;
    familyName: string | null;
    givenName: string | null;
  },
): Pick<
  ApiGeneration,
  "id" | "name" | "sortOrder" | "startDate" | "endDate" | "updatedAt" | "updatedBy"
> => {
  if (!generation.updatedBy || generation.updatedBy.id !== currentUser.id) {
    return generation;
  }

  const resolvedName =
    trimToNull(generation.updatedBy.name) ??
    currentUser.name ??
    generation.updatedBy.name;

  return {
    ...generation,
    updatedBy: {
      ...generation.updatedBy,
      name: resolvedName,
      familyName: generation.updatedBy.familyName ?? currentUser.familyName,
      givenName: generation.updatedBy.givenName ?? currentUser.givenName,
    },
  };
};

export const toGenerationOption = (
  generation: Pick<
    ApiGeneration,
    "id" | "name" | "sortOrder" | "startDate" | "endDate" | "updatedAt" | "updatedBy"
  >,
): DashboardGenerationOption => ({
  id: generation.id,
  name: generation.name,
  sortOrder: generation.sortOrder,
  startDate: generation.startDate,
  endDate: generation.endDate,
  updatedAt: generation.updatedAt,
  updatedBy: generation.updatedBy,
  path: buildDashboardGenerationPath(generation),
});

export const resolveGenerationOptionFromRouteName = (
  options: readonly DashboardGenerationOption[],
  generationRouteName: string,
): DashboardGenerationOption | null => {
  return (
    options.find((option) =>
      isSameGenerationRouteName(option.name, generationRouteName),
    ) ?? null
  );
};
