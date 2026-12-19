import { sanitizeRichTextHtml } from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";

export const isPrivilegedActor = (role: string): boolean =>
  role === "president" || role === "vice_president";

export const sanitizeRecruitingPlanContentField = <
  T extends { content: string },
>(
  plan: T,
): T => ({
  ...plan,
  content: sanitizeRichTextHtml(plan.content),
});

export const assertRecruitmentPeriod = (
  startAt: number,
  endAt: number,
): void => {
  if (startAt > endAt) {
    throw AppError.badRequest(
      "모집 시작 일시는 모집 종료 일시보다 늦을 수 없습니다.",
    );
  }
};
