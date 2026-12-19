"use server";

import type { AdminWriteActionResult } from "@/features/dashboard/model/admin-write-result";
import { writeRequest } from "@/features/dashboard/server/admin-write-core";
import { CACHE_TAGS } from "@/server/cache/tags";
import {
  apiSiteSettingsSchema,
  apiUpdateSiteSettingsInputSchema,
} from "@yonyoung/contracts/schemas";
import type { ApiSiteSettings, ApiUpdateSiteSettingsInput } from "@yonyoung/contracts";

export const updateSiteSettingsAction = async (
  input: ApiUpdateSiteSettingsInput,
): Promise<AdminWriteActionResult<ApiSiteSettings>> => {
  const parsedPayload = apiUpdateSiteSettingsInputSchema.safeParse(input);
  if (!parsedPayload.success) {
    const firstIssue = parsedPayload.error.issues[0];
    const firstPath = firstIssue?.path[0];
    const issueMessage =
      firstPath === "footerEmail"
        ? "이메일 형식이 올바르지 않습니다."
        : firstPath === "donateAccountNumber"
          ? "계좌번호는 숫자와 -만 입력할 수 있으며 최대 50자입니다."
          : // 홈 히어로 종류·대상 규칙은 계약이 적은 문장을 그대로 보여 준다.
            firstIssue?.code === "custom"
            ? firstIssue.message
            : "기본 설정 입력값 형식을 확인해 주세요.";

    return {
      ok: false,
      errorMessage: issueMessage,
      status: 400,
      code: "VALIDATION_ERROR",
      requestId: null,
    };
  }

  const payload = parsedPayload.data;
  return writeRequest({
    path: "/site-settings",
    method: "PATCH",
    body: payload,
    responseSchema: apiSiteSettingsSchema,
    accessScope: "leadership",
    tags: [CACHE_TAGS.admin.siteSettings, CACHE_TAGS.public.siteSettings],
  });
};
