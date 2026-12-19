import type { AuthSession } from "@/features/auth/model/auth-shared";
import {
  canAccessAdminPage,
  canManageGenerations,
  canManageGlobalUsers,
  getRoleFromSession,
  isAdminSession,
  isPresidentRole,
} from "@/features/auth/model/auth-shared";

export type AdminWriteAccessScope =
  "verified_member" | "manager" | "leadership" | "president" | "user_manager";

export const canPerformAdminWrite = (
  session: AuthSession | null | undefined,
  scope: AdminWriteAccessScope,
): boolean => {
  switch (scope) {
    case "verified_member":
      return canAccessAdminPage(session);
    case "manager":
      return isAdminSession(session);
    case "leadership":
      return canManageGenerations(session);
    case "president":
      return isPresidentRole(getRoleFromSession(session));
    case "user_manager":
      return canManageGlobalUsers(session);
    default:
      return false;
  }
};
