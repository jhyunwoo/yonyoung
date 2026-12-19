import type { z } from "zod";
import { GRADUATION_SNAP_LIMITS } from "@yonyoung/contracts/graduation-snap";
import {
  requireMeaningfulRichText,
  sanitizeRichTextHtml,
} from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";
import type { ApiUpdateGraduationSnapSchema } from "./graduation-snap.contract";
import type { GraduationSnapUpdate } from "./graduation-snap.model";

type GraduationSnapImageInput = {
  imageUrl: string;
  width?: number | null;
  height?: number | null;
};

/** 안내 카드 본문은 전시·활동 설명과 같은 sanitizer를 거쳐 응답한다. */
export const sanitizeGraduationSnapNotices = <
  T extends { notices: { title: string; bodyHtml: string }[] },
>(
  content: T,
): T => ({
  ...content,
  notices: content.notices.map((notice) => ({
    ...notice,
    bodyHtml: sanitizeRichTextHtml(notice.bodyHtml),
  })),
});

const toStoredImage = (image: GraduationSnapImageInput) => ({
  imageUrl: image.imageUrl,
  width: image.width ?? null,
  height: image.height ?? null,
});

/**
 * 검증한 입력을 저장 형식으로 바꾼다. 안내 본문은 sanitize 후에도 내용이 남아 있어야 하고,
 * 빈 패키지 강조 문구는 null(표시 안 함)로 저장한다.
 */
export const toGraduationSnapUpdate = (
  body: Omit<z.output<typeof ApiUpdateGraduationSnapSchema>, "expectedVersion">,
): GraduationSnapUpdate => {
  const {
    posterImage,
    featureImage,
    packages,
    notices,
    portfolioImages,
    ...rest
  } = body;
  const update: GraduationSnapUpdate = { ...rest };

  if (posterImage !== undefined) {
    update.posterImage = posterImage ? toStoredImage(posterImage) : null;
  }
  if (featureImage !== undefined) {
    update.featureImage = featureImage ? toStoredImage(featureImage) : null;
  }
  if (packages !== undefined) {
    update.packages = packages.map((item) => ({
      ...item,
      badge: item.badge ? item.badge : null,
    }));
  }
  if (notices !== undefined) {
    update.notices = notices.map((notice) => {
      const bodyHtml = requireMeaningfulRichText(
        notice.bodyHtml,
        "안내 카드 본문은 비워둘 수 없습니다.",
      );
      // 길이는 저장할 값(sanitize 결과)으로 잰다. 보낸 값으로 재면 sanitize가 늘린 본문이 저장된 뒤
      // 그대로 다시 보낼 때 한도에 걸린다.
      if (bodyHtml.length > GRADUATION_SNAP_LIMITS.noticeBodyHtmlMaxLength) {
        throw AppError.badRequest(
          `안내 카드 본문은 ${GRADUATION_SNAP_LIMITS.noticeBodyHtmlMaxLength}자 이하여야 합니다.`,
        );
      }
      return { title: notice.title, bodyHtml };
    });
  }
  if (portfolioImages !== undefined) {
    update.portfolioImages = portfolioImages.map(toStoredImage);
  }

  return update;
};
