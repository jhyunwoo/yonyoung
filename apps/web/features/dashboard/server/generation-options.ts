import "server-only";
import { serverAuthGuard } from "@/features/auth/server/auth-guard";
import type { AuthSession } from "@/features/auth/model/auth-shared";
import { fetchGenerationsFromServer } from "@/features/dashboard/server/generation-fetcher";
import { getAccessibleGenerations } from "@/features/dashboard/model/generation-access";
import {
  type DashboardGenerationOption,
  toGenerationOption,
  withCurrentUserUpdatedByFallback,
} from "@/features/dashboard/model/generation-options";
import { asRecord } from "@/shared/http/http";
import { trimToNull } from "@/shared/utils/trim-to-null";

export const getAccessibleDashboardGenerationOptions = async (
  session: AuthSession,
  options?: {
    profile?: Record<string, unknown> | null;
  },
): Promise<DashboardGenerationOption[]> => {
  const profilePromise =
    options?.profile !== undefined
      ? Promise.resolve(options.profile)
      : serverAuthGuard.getCurrentUserProfile(session);

  // 프로필 조회와 기수 목록 조회는 서로 독립 — 병렬로 실행해 왕복 시간을 줄인다
  const generationsPromise = fetchGenerationsFromServer();
  const profile = await profilePromise;
  const generations = await generationsPromise;
  const mergedUser = {
    ...session.user,
    ...(asRecord(profile) ?? {}),
  };
  const currentUserProfile = {
    id: session.user.id,
    name: trimToNull(mergedUser.name),
    familyName: trimToNull(mergedUser.familyName),
    givenName: trimToNull(mergedUser.givenName),
  };

  const accessibleGenerations = getAccessibleGenerations(
    {
      user: mergedUser,
    },
    generations,
  );

  return accessibleGenerations
    .map((generation) => withCurrentUserUpdatedByFallback(generation, currentUserProfile))
    .map(toGenerationOption);
};
