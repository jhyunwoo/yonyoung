"use server";

import {
  writeRequest,
  type AdminWriteActionResult,
} from "@/features/dashboard/actions/admin-write-core";
import { describeValidationIssue } from "@/features/dashboard/actions/action-input";
import { CACHE_TAGS } from "@/server/cache/tags";
import {
  apiGraduationSnapSchema,
  apiUpdateGraduationSnapInputSchema,
  type ApiGraduationSnap,
  type ApiUpdateGraduationSnapInput,
} from "@yonyoung/contracts/graduation-snap";

/** 졸업스냅 페이지 내용 수정. 바꾼 항목만 보내도 되고, 목록은 통째로 바뀐다. */
export const updateGraduationSnapAction = async (
  input: ApiUpdateGraduationSnapInput,
): Promise<AdminWriteActionResult<ApiGraduationSnap>> => {
  const parsedPayload = apiUpdateGraduationSnapInputSchema.safeParse(input);
  if (!parsedPayload.success) {
    const firstIssue = parsedPayload.error.issues[0];
    return {
      ok: false,
      // 기간·중복 사진 규칙은 계약이 적은 문장이 더 구체적이다.
      errorMessage:
        firstIssue?.code === "custom"
          ? firstIssue.message
          : describeValidationIssue(firstIssue),
      status: 400,
      code: "VALIDATION_ERROR",
      requestId: null,
    };
  }

  return writeRequest({
    path: "/graduation-snap",
    method: "PATCH",
    body: parsedPayload.data,
    responseSchema: apiGraduationSnapSchema,
    accessScope: "leadership",
    tags: [CACHE_TAGS.admin.graduationSnap, CACHE_TAGS.public.graduationSnap],
  });
};
