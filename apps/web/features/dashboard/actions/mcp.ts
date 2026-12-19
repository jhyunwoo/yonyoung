"use server";

import type { AdminWriteActionResult } from "@/features/dashboard/model/admin-write-result";
import {
  readNoContentSchema,
  writeRequest,
} from "@/features/dashboard/server/admin-write-core";

export const revokeMcpConnectionAction = async (
  clientId: string,
): Promise<AdminWriteActionResult<void>> =>
  writeRequest({
    path: `/mcp/connections/${encodeURIComponent(clientId)}`,
    method: "DELETE",
    responseSchema: readNoContentSchema,
    tags: [],
    accessScope: "verified_member",
  });
