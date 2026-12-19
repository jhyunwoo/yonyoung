"use server";

import type { AdminWriteActionResult } from "@/features/dashboard/model/admin-write-result";
import { writeRequest } from "@/features/dashboard/server/admin-write-core";
import { describeValidationIssue } from "@/features/dashboard/model/action-input";
import { CACHE_TAGS } from "@/server/cache/tags";
import {
  apiGraduationSnapSchema,
  apiUpdateGraduationSnapInputSchema,
  type ApiGraduationSnap,
  type ApiUpdateGraduationSnapInput,
} from "@yonyoung/contracts/graduation-snap";

const VERSION_CONFLICT_MESSAGE =
  "다른 관리자가 먼저 저장했습니다. 새로고침한 뒤 다시 저장해 주세요.";

/**
 * 졸업스냅 페이지 내용 수정. 바꾼 항목만 보내도 되고, 목록은 통째로 바뀐다.
 * `expectedVersion`에는 편집을 시작할 때 읽은 `version`을 보낸다. 그사이 다른 관리자가
 * 저장했으면 저장하지 않고 409로 실패한다.
 */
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

  const result = await writeRequest({
    path: "/graduation-snap",
    method: "PATCH",
    body: parsedPayload.data,
    responseSchema: apiGraduationSnapSchema,
    accessScope: "leadership",
    tags: [CACHE_TAGS.admin.graduationSnap, CACHE_TAGS.public.graduationSnap],
  });
  if (!result.ok && result.status === 409 && result.code === "VERSION_CONFLICT") {
    return { ...result, errorMessage: VERSION_CONFLICT_MESSAGE };
  }
  return result;
};
