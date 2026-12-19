import { z } from "zod";
import { DEFAULT_SITE_SETTINGS } from "@yonyoung/contracts";
import { DEFAULT_GRADUATION_SNAP } from "@yonyoung/contracts/graduation-snap";
import type { GenerationEntity } from "../generations/generation.model";
import type { GraduationSnapEntity } from "../graduation-snap/graduation-snap.model";
import {
  isEntityPageViewType,
  normalizePageViewResourceId,
  type ViewResourceType,
} from "../page-views/page-view.model";
import type { UserEntity } from "../users/user.model";
import { sanitizeRichTextHtml } from "../../shared/content/rich-text";
import { AppError } from "../../shared/errors/AppError";
import {
  ALLOWED_ATTACHMENT_CONTENT_TYPES,
  ALLOWED_IMAGE_CONTENT_TYPES,
} from "../../shared/storage/object-keys";
import { isHttpUrl } from "../../shared/validation/url";

const ViewResourceIdSchema = z.string().uuid();
const sanitizeExhibitionDescriptionField = <T extends { description: string }>(
  exhibition: T,
): T => ({
  ...exhibition,
  description: sanitizeRichTextHtml(exhibition.description),
});

const sanitizeActivityDescriptionField = <T extends { description: string }>(
  activity: T,
): T => ({
  ...activity,
  description: sanitizeRichTextHtml(activity.description),
});

type PublicMediaEntity = {
  coverImageUrl: string;
  detailImages: Array<{ imageUrl: string }>;
};

const sanitizePublicMediaUrls = <T extends PublicMediaEntity>(
  entity: T,
): T | null => {
  if (!isHttpUrl(entity.coverImageUrl)) {
    return null;
  }

  return {
    ...entity,
    detailImages: entity.detailImages.filter((image) =>
      isHttpUrl(image.imageUrl),
    ),
  };
};

/**
 * 공개 응답에는 마지막 수정자(관리자 id·이름·역할)를 싣지 않는다. 관리자 화면에서만 쓰는
 * 정보이고 공개 캐시에 그대로 남는다. 계약상 nullable 이라 null로 비운다.
 */
export const withoutEditorInfo = <T extends { updatedBy?: unknown }>(
  entity: T,
): T => ("updatedBy" in entity ? { ...entity, updatedBy: null } : entity);

export const sanitizePublicActivity = <
  T extends PublicMediaEntity & { description: string; updatedBy?: unknown },
>(
  activity: T,
): T | null => {
  const sanitized = sanitizePublicMediaUrls(activity);
  return sanitized
    ? withoutEditorInfo(sanitizeActivityDescriptionField(sanitized))
    : null;
};

export const sanitizePublicExhibition = <
  T extends PublicMediaEntity & { description: string; updatedBy?: unknown },
>(
  exhibition: T,
): T | null => {
  const sanitized = sanitizePublicMediaUrls(exhibition);
  return sanitized
    ? withoutEditorInfo(sanitizeExhibitionDescriptionField(sanitized))
    : null;
};

export const sanitizePublicLinktree = <
  T extends {
    items: Array<{ link: string; updatedBy?: unknown }>;
    updatedBy?: unknown;
  },
>(
  linktree: T,
): T =>
  withoutEditorInfo({
    ...linktree,
    // 기존 데이터에 남아 있을 수 있는 실행 가능 URL 스킴을 공개 링크로 재노출하지 않는다.
    items: linktree.items
      .filter((item) => isHttpUrl(item.link))
      .map(withoutEditorInfo),
  });

export const sanitizePublicSiteSettings = <
  T extends { footerOpenChatUrl: string },
>(
  settings: T,
): T => ({
  ...settings,
  footerOpenChatUrl: isHttpUrl(settings.footerOpenChatUrl)
    ? settings.footerOpenChatUrl
    : DEFAULT_SITE_SETTINGS.footerOpenChatUrl,
});

export const sanitizePublicRecruitingPlan = <
  T extends { content: string; promotionImageUrls: string[] },
>(
  plan: T,
): T => ({
  ...plan,
  content: sanitizeRichTextHtml(plan.content),
  promotionImageUrls: plan.promotionImageUrls.filter(isHttpUrl),
});

const sanitizePublicGraduationSnapImage = (
  image: GraduationSnapEntity["posterImage"],
): GraduationSnapEntity["posterImage"] =>
  image && isHttpUrl(image.imageUrl) ? image : null;

export const sanitizePublicGraduationSnap = (
  content: GraduationSnapEntity,
): GraduationSnapEntity => ({
  ...content,
  applyUrl: isHttpUrl(content.applyUrl)
    ? content.applyUrl
    : DEFAULT_GRADUATION_SNAP.applyUrl,
  contactUrl: isHttpUrl(content.contactUrl)
    ? content.contactUrl
    : DEFAULT_GRADUATION_SNAP.contactUrl,
  posterImage: sanitizePublicGraduationSnapImage(content.posterImage),
  featureImage: sanitizePublicGraduationSnapImage(content.featureImage),
  notices: content.notices.map((notice) => ({
    ...notice,
    bodyHtml: sanitizeRichTextHtml(notice.bodyHtml),
  })),
  portfolioImages: content.portfolioImages.filter((image) =>
    isHttpUrl(image.imageUrl),
  ),
});

const CONTENT_TYPE_BY_EXTENSION = {
  avif: "image/avif",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} satisfies Record<string, (typeof ALLOWED_IMAGE_CONTENT_TYPES)[number]>;

const ATTACHMENT_CONTENT_TYPE_BY_EXTENSION = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  hwp: "application/x-hwp",
  hwpx: "application/vnd.hancom.hwpx",
  zip: "application/zip",
} satisfies Record<string, (typeof ALLOWED_ATTACHMENT_CONTENT_TYPES)[number]>;

type ResolvedPublicMediaContentType = {
  contentType: string;
  // 문서류 첨부는 인라인 렌더링 대신 다운로드(Content-Disposition: attachment)로 응답한다
  isAttachment: boolean;
};

export const resolvePublicMediaContentType = (
  objectKey: string,
  metadataContentType: string | null | undefined,
): ResolvedPublicMediaContentType | null => {
  const normalizedContentType = metadataContentType?.trim().toLowerCase();
  if (normalizedContentType) {
    if (
      ALLOWED_IMAGE_CONTENT_TYPES.includes(
        normalizedContentType as (typeof ALLOWED_IMAGE_CONTENT_TYPES)[number],
      )
    ) {
      return { contentType: normalizedContentType, isAttachment: false };
    }

    if (
      ALLOWED_ATTACHMENT_CONTENT_TYPES.includes(
        normalizedContentType as (typeof ALLOWED_ATTACHMENT_CONTENT_TYPES)[number],
      )
    ) {
      return { contentType: normalizedContentType, isAttachment: true };
    }
  }

  const fileName = objectKey.split("/").at(-1)?.toLowerCase() ?? "";
  const extension = fileName.split(".").at(-1);
  if (!extension) {
    return null;
  }

  if (extension in CONTENT_TYPE_BY_EXTENSION) {
    return {
      contentType:
        CONTENT_TYPE_BY_EXTENSION[
          extension as keyof typeof CONTENT_TYPE_BY_EXTENSION
        ],
      isAttachment: false,
    };
  }

  if (extension in ATTACHMENT_CONTENT_TYPE_BY_EXTENSION) {
    return {
      contentType:
        ATTACHMENT_CONTENT_TYPE_BY_EXTENSION[
          extension as keyof typeof ATTACHMENT_CONTENT_TYPE_BY_EXTENSION
        ],
      isAttachment: true,
    };
  }

  return null;
};

// objectKey의 fileToken(`{uuid}-{safeFileName}`)에서 uuid 접두어를 제거해 다운로드 파일명을 만든다
export const buildAttachmentDownloadName = (fileToken: string): string => {
  const stripped = fileToken.replace(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
    "",
  );
  return stripped.length > 0 ? stripped : fileToken;
};

const readMemberSortName = (member: {
  familyName: string | null;
  givenName: string | null;
  name: string;
}): string => {
  const familyName = member.familyName?.trim() ?? "";
  const givenName = member.givenName?.trim() ?? "";
  if (familyName.length > 0 && givenName.length > 0) {
    return `${familyName}${givenName}`;
  }
  return member.name.trim();
};

/** 기수를 최신순으로 두고, 각 기수에 속한 회원을 이름순으로 묶는다. */
export const buildPhotographerDirectory = (
  generations: GenerationEntity[],
  users: UserEntity[],
) =>
  [...generations]
    .sort((a, b) => b.sortOrder - a.sortOrder)
    .map((generation) => {
      const members = users
        .filter((user) =>
          ((user.generationIds?.length ?? 0) > 0
            ? (user.generationIds ?? [])
            : user.generationId
              ? [user.generationId]
              : []
          ).includes(generation.id),
        )
        .map((user) => ({
          id: user.id,
          name: user.name,
          image: user.image && isHttpUrl(user.image) ? user.image : null,
          showcaseImageUrls: user.showcaseImageUrls.filter(isHttpUrl),
          familyName: user.familyName,
          givenName: user.givenName,
          collaborationAvailable: user.collaborationAvailable,
          personalLink:
            user.personalLink && isHttpUrl(user.personalLink)
              ? user.personalLink
              : null,
          role: user.role,
          generationId: generation.id,
        }))
        .sort((a, b) =>
          readMemberSortName(a).localeCompare(readMemberSortName(b), "ko"),
        );

      return {
        id: generation.id,
        name: generation.name,
        sortOrder: generation.sortOrder,
        startDate: generation.startDate,
        endDate: generation.endDate,
        members,
      };
    });

/**
 * 쉼표로 이어 붙인 ID를 다듬고 중복을 없앤 뒤 개수와 형식을 검사한다.
 * `resourceIds`는 요청한 철자 그대로, `normalizedResourceIds`는 저장소 조회용이다.
 */
export const parseViewCountQuery = (
  resourceType: ViewResourceType,
  rawIds: string,
): { resourceIds: string[]; normalizedResourceIds: string[] } => {
  const resourceIds = Array.from(
    new Set(
      rawIds
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0),
    ),
  );

  if (resourceIds.length === 0) {
    throw AppError.badRequest("resourceIds에 유효한 ID가 포함되어야 합니다.");
  }

  if (resourceIds.length > 100) {
    throw AppError.badRequest(
      "한 번에 최대 100개의 리소스만 조회할 수 있습니다.",
    );
  }

  if (isEntityPageViewType(resourceType)) {
    const invalidResourceId = resourceIds.find(
      (id) => !ViewResourceIdSchema.safeParse(id).success,
    );
    if (invalidResourceId) {
      throw AppError.badRequest("resourceIds에는 UUID만 포함할 수 있습니다.");
    }
  }

  const normalizedResourceIds = Array.from(
    new Set(
      resourceIds.map((resourceId) =>
        normalizePageViewResourceId(resourceType, resourceId),
      ),
    ),
  );
  return { resourceIds, normalizedResourceIds };
};

// 요청된 모든 리소스 ID에 대해 결과를 보장 (없으면 0)
export const zeroFillViewCounts = (
  resourceType: ViewResourceType,
  resourceIds: string[],
  counts: Record<string, number>,
): Record<string, number> => {
  const result: Record<string, number> = {};
  for (const id of resourceIds) {
    const normalizedId = normalizePageViewResourceId(resourceType, id);
    result[id] = counts[normalizedId] ?? 0;
  }
  return result;
};
