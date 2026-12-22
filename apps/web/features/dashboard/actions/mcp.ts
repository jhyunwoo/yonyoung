"use server";

import {
  apiMcpRegistrationRemovalSchema,
  type ApiMcpRegistrationRemoval,
} from "@yonyoung/contracts/mcp";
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

/** 내 연결을 해제하고, 다른 부원이 쓰지 않으면 앱 등록까지 지웁니다. */
export const deleteMcpRegistrationAction = async (
  clientId: string,
): Promise<AdminWriteActionResult<ApiMcpRegistrationRemoval>> =>
  writeRequest({
    path: `/mcp/connections/${encodeURIComponent(clientId)}/registration`,
    method: "DELETE",
    responseSchema: apiMcpRegistrationRemovalSchema,
    tags: [],
    accessScope: "verified_member",
  });

/** 앱 등록과 모든 부원의 연결을 지웁니다. 회장과 부회장 전용입니다. */
export const deleteMcpClientAction = async (
  clientId: string,
): Promise<AdminWriteActionResult<void>> =>
  writeRequest({
    path: `/mcp/clients/${encodeURIComponent(clientId)}`,
    method: "DELETE",
    responseSchema: readNoContentSchema,
    tags: [],
    accessScope: "leadership",
  });
