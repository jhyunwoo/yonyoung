import "server-only";

import { forbidden } from "next/navigation";
import type { AuthSession } from "@/features/auth/model/auth-shared";
import {
  canPerformAdminWrite,
  type AdminWriteAccessScope,
} from "@/features/dashboard/model/admin-write-access";

export const assertAdminWriteAccess = (
  session: AuthSession | null | undefined,
  scope: AdminWriteAccessScope,
): void => {
  if (!canPerformAdminWrite(session, scope)) {
    forbidden();
  }
};
