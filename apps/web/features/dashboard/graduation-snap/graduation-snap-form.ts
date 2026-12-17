import type { z } from "zod";
import {
  GRADUATION_SNAP_LIMITS,
  apiUpdateGraduationSnapInputSchema,
  type ApiGraduationSnap,
  type ApiGraduationSnapImage,
  type ApiUpdateGraduationSnapInput,
} from "@yonyoung/contracts/graduation-snap";
import { hasMeaningfulRichTextHtml } from "@/features/media/rich-text/rich-text";

/*
  졸업스냅 편집 폼의 순수 계산. 폼 초안(목록 항목마다 React key 를 단 값)과 API 입력을 오가고,
  계약 스키마 검증 실패를 "어느 칸이 왜 틀렸는지" 한국어 문장으로 바꾼다.
  사진(포스터·대표 사진·포트폴리오)은 업로드가 끼어 있어 폼 컴포넌트가 따로 다룬다.
*/

export type GraduationSnapPackageDetailDraft = {
  key: string;
  label: string;
  value: string;
};

export type GraduationSnapPackageDraft = {
  key: string;
  name: string;
  /** 비우면 뱃지를 그리지 않는다(API 에는 null 로 보낸다). */
  badge: string;
  price: string;
  details: GraduationSnapPackageDetailDraft[];
};

export type GraduationSnapDeliveryStepDraft = {
  key: string;
  title: string;
  body: string;
};

export type GraduationSnapNoticeDraft = { key: string; title: string; bodyHtml: string };

export type GraduationSnapDraft = {
  /** 편집을 시작할 때 읽은 버전. 저장할 때 expectedVersion 으로 보내 다른 관리자의 저장을 덮어쓰지 않는다. */
  version: number;
  title: string;
  intro: string;
  applyStartDate: string;
  applyEndDate: string;
  shootStartDate: string;
  shootEndDate: string;
  applyUrl: string;
  applyButtonLabel: string;
  contactUrl: string;
  credit: string;
  packages: GraduationSnapPackageDraft[];
  deliverySteps: GraduationSnapDeliveryStepDraft[];
  deliveryNoteTitle: string;
  deliveryNoteBody: string;
  noticeTitle: string;
  notices: GraduationSnapNoticeDraft[];
  closingTitle: string;
  closingText: string;
  portfolioDescription: string;
  portfolioClosingTitle: string;
};

/** 사진을 뺀 입력. 사진은 업로드가 끝난 뒤 폼이 채워 넣는다. */
export type GraduationSnapTextInput = Omit<
  ApiUpdateGraduationSnapInput,
  "posterImage" | "featureImage" | "portfolioImages"
>;

/**
 * 서버 값으로 초안을 만든다. key 는 순서 기반이라 서버 렌더와 하이드레이션이 같은 값을 갖는다.
 * 새로 추가하는 항목의 key 는 폼이 브라우저에서 만든다.
 */
export const toGraduationSnapDraft = (snap: ApiGraduationSnap): GraduationSnapDraft => ({
  version: snap.version,
  title: snap.title,
  intro: snap.intro,
  applyStartDate: snap.applyStartDate,
  applyEndDate: snap.applyEndDate,
  shootStartDate: snap.shootStartDate,
  shootEndDate: snap.shootEndDate,
  applyUrl: snap.applyUrl,
  applyButtonLabel: snap.applyButtonLabel,
  contactUrl: snap.contactUrl,
  credit: snap.credit,
  packages: snap.packages.map((item, index) => ({
    key: `package-${index}`,
    name: item.name,
    badge: item.badge ?? "",
    price: item.price,
    details: item.details.map((detail, detailIndex) => ({
      key: `package-${index}-detail-${detailIndex}`,
      label: detail.label,
      value: detail.value,
    })),
  })),
  deliverySteps: snap.deliverySteps.map((step, index) => ({
    key: `step-${index}`,
    title: step.title,
    body: step.body,
  })),
  deliveryNoteTitle: snap.deliveryNoteTitle,
  deliveryNoteBody: snap.deliveryNoteBody,
  noticeTitle: snap.noticeTitle,
  notices: snap.notices.map((notice, index) => ({
    key: `notice-${index}`,
    title: notice.title,
    bodyHtml: notice.bodyHtml,
  })),
  closingTitle: snap.closingTitle,
  closingText: snap.closingText,
  portfolioDescription: snap.portfolioDescription,
  portfolioClosingTitle: snap.portfolioClosingTitle,
});

/** 초안을 저장 입력으로 바꾼다. 앞뒤 공백을 지우고 빈 뱃지는 null 로 보낸다. */
export const buildGraduationSnapTextInput = (
  draft: GraduationSnapDraft,
): GraduationSnapTextInput => ({
  expectedVersion: draft.version,
  title: draft.title.trim(),
  intro: draft.intro.trim(),
  applyStartDate: draft.applyStartDate,
  applyEndDate: draft.applyEndDate,
  shootStartDate: draft.shootStartDate,
  shootEndDate: draft.shootEndDate,
  applyUrl: draft.applyUrl.trim(),
  applyButtonLabel: draft.applyButtonLabel.trim(),
  contactUrl: draft.contactUrl.trim(),
  credit: draft.credit.trim(),
  packages: draft.packages.map((item) => ({
    name: item.name.trim(),
    badge: item.badge.trim() || null,
    price: item.price.trim(),
    details: item.details.map((detail) => ({
      label: detail.label.trim(),
      value: detail.value.trim(),
    })),
  })),
  deliverySteps: draft.deliverySteps.map((step) => ({
    title: step.title.trim(),
    body: step.body.trim(),
  })),
  deliveryNoteTitle: draft.deliveryNoteTitle.trim(),
  deliveryNoteBody: draft.deliveryNoteBody.trim(),
  noticeTitle: draft.noticeTitle.trim(),
  notices: draft.notices.map((notice) => ({
    title: notice.title.trim(),
    bodyHtml: notice.bodyHtml,
  })),
  closingTitle: draft.closingTitle.trim(),
  closingText: draft.closingText.trim(),
  portfolioDescription: draft.portfolioDescription.trim(),
  portfolioClosingTitle: draft.portfolioClosingTitle.trim(),
});

const FIELD_LABELS: Record<
  Exclude<keyof ApiUpdateGraduationSnapInput, "expectedVersion">,
  string
> = {
  title: "페이지 제목",
  intro: "인사말",
  applyStartDate: "신청 시작일",
  applyEndDate: "신청 마감일",
  shootStartDate: "촬영 시작일",
  shootEndDate: "촬영 종료일",
  applyUrl: "신청 링크",
  applyButtonLabel: "신청 버튼 문구",
  contactUrl: "문의 링크",
  posterImage: "포스터",
  featureImage: "대표 이미지",
  credit: "작가 표기",
  packages: "패키지",
  deliverySteps: "사진 제공 단계",
  deliveryNoteTitle: "A컷/B컷 설명 제목",
  deliveryNoteBody: "A컷/B컷 설명 본문",
  noticeTitle: "안내 구역 제목",
  notices: "안내 카드",
  closingTitle: "마무리 제목",
  closingText: "마무리 문구",
  portfolioDescription: "포트폴리오 설명",
  portfolioClosingTitle: "포트폴리오 마무리 제목",
  portfolioImages: "포트폴리오 사진",
};

const ITEM_FIELD_LABELS: Record<string, string> = {
  name: "이름",
  badge: "뱃지",
  price: "가격",
  details: "구성 항목",
  label: "항목 이름",
  value: "내용",
  title: "제목",
  body: "설명",
  bodyHtml: "본문",
};

const DATE_FIELDS = new Set<PropertyKey>([
  "applyStartDate",
  "applyEndDate",
  "shootStartDate",
  "shootEndDate",
]);

/** `["packages", 1, "details", 0, "label"]` → `패키지 2 · 구성 항목 1 · 항목 이름` */
export const describeGraduationSnapField = (path: readonly PropertyKey[]): string => {
  const [field, ...rest] = path;
  const parts = [FIELD_LABELS[field as keyof typeof FIELD_LABELS] ?? "입력값"];
  for (const segment of rest) {
    if (typeof segment === "number") {
      parts[parts.length - 1] = `${parts[parts.length - 1]} ${segment + 1}`;
    } else if (typeof segment === "string") {
      parts.push(ITEM_FIELD_LABELS[segment] ?? segment);
    }
  }
  return parts.join(" · ");
};

/** 계약 스키마 검증 실패 하나를 관리자에게 보여 줄 문장으로 바꾼다. */
export const describeGraduationSnapIssue = (issue: z.core.$ZodIssue): string => {
  const field = describeGraduationSnapField(issue.path);
  switch (issue.code) {
    case "custom":
      // 날짜 형식 검사는 어느 칸인지 말하지 않는다. 기간·중복 사진 규칙은 계약 문장이 더 구체적이다.
      return issue.path.length === 1 &&
        DATE_FIELDS.has(issue.path[0]!) &&
        /형식/.test(issue.message)
        ? `${field}을 입력해 주세요.`
        : issue.message;
    case "too_small":
      return `${field}을(를) 입력해 주세요.`;
    case "too_big":
      return issue.origin === "array"
        ? `${field}은(는) 최대 ${String(issue.maximum)}개까지 넣을 수 있습니다.`
        : `${field}은(는) 최대 ${String(issue.maximum)}자까지 입력할 수 있습니다.`;
    case "invalid_format":
      return issue.format === "url"
        ? `${field}은(는) http:// 또는 https:// 로 시작하는 주소여야 합니다.`
        : `${field}의 형식이 올바르지 않습니다.`;
    default:
      return `${field} 입력값을 확인해 주세요.`;
  }
};

/**
 * 저장 전에 계약 스키마로 미리 검사한다. 사진을 올린 뒤에 거절되면 올린 파일이 고아가 되므로
 * 업로드보다 먼저 막는다. 문제가 없으면 null 이다.
 */
export const validateGraduationSnapTextInput = (
  input: GraduationSnapTextInput,
): string | null => {
  // 계약은 보낸 본문을 넉넉한 상한(noticeBodyHtmlInputMaxLength)으로만 보고, 저장 한도는 API 가
  // sanitize 한 결과로 잰다. 그 한도를 넘으면 사진을 올린 뒤에 거절되므로 보낸 길이로 미리 막는다.
  // 계약 검사보다 먼저 보아야 넉넉한 상한보다 긴 본문에도 실제 한도를 알려 준다.
  const { noticeBodyHtmlMaxLength } = GRADUATION_SNAP_LIMITS;
  const longNoticeIndex = (input.notices ?? []).findIndex(
    (notice) => notice.bodyHtml.length > noticeBodyHtmlMaxLength,
  );
  if (longNoticeIndex >= 0) {
    return `${describeGraduationSnapField(["notices", longNoticeIndex, "bodyHtml"])}은(는) 서식을 포함해 최대 ${String(noticeBodyHtmlMaxLength)}자까지 저장할 수 있습니다. 내용을 줄여 주세요.`;
  }

  const parsed = apiUpdateGraduationSnapInputSchema.safeParse(input);
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    return issue ? describeGraduationSnapIssue(issue) : "입력값을 확인해 주세요.";
  }

  // 에디터의 빈 문서(<p></p>)는 글자 수 검사를 통과하므로 따로 본다.
  const emptyNoticeIndex = (input.notices ?? []).findIndex(
    (notice) => !hasMeaningfulRichTextHtml(notice.bodyHtml),
  );
  if (emptyNoticeIndex >= 0) {
    return `${describeGraduationSnapField(["notices", emptyNoticeIndex, "bodyHtml"])}을(를) 입력해 주세요.`;
  }

  return null;
};

/** 저장할 사진 한 장. 원본 크기를 모르면 null 로 보낸다. */
export const toGraduationSnapImageInput = (image: {
  imageUrl: string;
  width?: number | null;
  height?: number | null;
}): ApiGraduationSnapImage => ({
  imageUrl: image.imageUrl,
  width: image.width ?? null,
  height: image.height ?? null,
});

/** 목록에서 index 의 항목을 delta 만큼 옮긴 새 배열. 범위를 벗어나면 그대로 돌려준다. */
export const moveListItem = <T>(
  items: readonly T[],
  index: number,
  delta: number,
): T[] => {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) {
    return [...items];
  }

  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved!);
  return next;
};
