import { z } from "zod";

/**
 * 졸업스냅 안내(`/about/graduation-snap`)·포트폴리오(`/about/graduation-snap/portfolio`) 페이지 내용.
 *
 * 행이 하나뿐인 싱글턴이다. 아직 아무도 저장하지 않았으면 API가 시안 문구(`DEFAULT_GRADUATION_SNAP`)를
 * 그대로 돌려주므로 페이지는 저장 전에도 동작한다. 사진은 코드에 기본값을 두지 않는다.
 */

/** 항목별 최대 길이·개수. 웹 폼과 API가 같은 값을 쓴다. */
export const GRADUATION_SNAP_LIMITS = {
  titleMaxLength: 100,
  introMaxLength: 1000,
  applyButtonLabelMaxLength: 40,
  creditMaxLength: 200,
  packagesMaxItems: 6,
  packageNameMaxLength: 50,
  packageBadgeMaxLength: 30,
  packagePriceMaxLength: 30,
  packageDetailsMaxItems: 10,
  packageDetailLabelMaxLength: 30,
  packageDetailValueMaxLength: 200,
  deliveryStepsMaxItems: 10,
  deliveryStepTitleMaxLength: 50,
  deliveryStepBodyMaxLength: 300,
  deliveryNoteTitleMaxLength: 50,
  deliveryNoteBodyMaxLength: 500,
  noticeTitleMaxLength: 100,
  noticesMaxItems: 10,
  noticeItemTitleMaxLength: 50,
  // 저장되는(sanitize를 거친) 안내 본문의 최대 길이. sanitizer는 rel 등을 고쳐 쓰며 길이를 늘릴 수 있어
  // 서버가 sanitize한 결과로 검사한다. 그래야 저장된 본문을 그대로 다시 보내도 통과한다.
  noticeBodyHtmlMaxLength: 10_000,
  // 보낸(sanitize 전) 안내 본문의 상한. 비정상적으로 큰 요청만 막는 넉넉한 값이다.
  noticeBodyHtmlInputMaxLength: 30_000,
  closingTitleMaxLength: 200,
  closingTextMaxLength: 500,
  portfolioDescriptionMaxLength: 200,
  portfolioClosingTitleMaxLength: 200,
  portfolioImagesMaxItems: 100,
} as const;

const GRADUATION_SNAP_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * `YYYY-MM-DD` 형식이고 달력에 있는 날짜인지 확인한다(`2027-02-30` 같은 값은 거절).
 * 공개 페이지가 신청 마감 여부를 이 값으로 판단하므로 자유 문구를 받지 않는다.
 */
export const isGraduationSnapDate = (value: string): boolean => {
  const match = GRADUATION_SNAP_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month! - 1 &&
    date.getUTCDate() === day
  );
};

const graduationSnapDateSchema = z
  .string()
  .refine(
    isGraduationSnapDate,
    "날짜는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.",
  );

const L = GRADUATION_SNAP_LIMITS;

const requiredText = (maxLength: number) =>
  z.string().trim().min(1).max(maxLength);
// 비우면 공개 페이지가 그 줄을 그리지 않는 보조 문구
const optionalText = (maxLength: number) => z.string().trim().max(maxLength);

// 응답 이미지. 원본 픽셀 크기는 측정에 실패한 형식(HEIC 등)이면 null이다.
export const apiGraduationSnapImageSchema = z.object({
  imageUrl: z.url(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

export type ApiGraduationSnapImage = z.infer<
  typeof apiGraduationSnapImageSchema
>;

export const apiGraduationSnapPackageDetailSchema = z.object({
  label: z.string(),
  value: z.string(),
});

export type ApiGraduationSnapPackageDetail = z.infer<
  typeof apiGraduationSnapPackageDetailSchema
>;

export const apiGraduationSnapPackageSchema = z.object({
  name: z.string(),
  badge: z.string().nullable(),
  price: z.string(),
  details: z.array(apiGraduationSnapPackageDetailSchema),
});

export type ApiGraduationSnapPackage = z.infer<
  typeof apiGraduationSnapPackageSchema
>;

export const apiGraduationSnapDeliveryStepSchema = z.object({
  title: z.string(),
  body: z.string(),
});

export type ApiGraduationSnapDeliveryStep = z.infer<
  typeof apiGraduationSnapDeliveryStepSchema
>;

export const apiGraduationSnapNoticeSchema = z.object({
  title: z.string(),
  // 리치텍스트 HTML. API가 전시·활동 설명과 같은 sanitizer를 거쳐 저장·응답한다.
  bodyHtml: z.string(),
});

export type ApiGraduationSnapNotice = z.infer<
  typeof apiGraduationSnapNoticeSchema
>;

export const apiGraduationSnapSchema = z.object({
  title: z.string(),
  intro: z.string(),
  applyStartDate: z.string(),
  applyEndDate: z.string(),
  shootStartDate: z.string(),
  shootEndDate: z.string(),
  applyUrl: z.url(),
  applyButtonLabel: z.string(),
  contactUrl: z.url(),
  posterImage: apiGraduationSnapImageSchema.nullable(),
  featureImage: apiGraduationSnapImageSchema.nullable(),
  credit: z.string(),
  packages: z.array(apiGraduationSnapPackageSchema),
  deliverySteps: z.array(apiGraduationSnapDeliveryStepSchema),
  deliveryNoteTitle: z.string(),
  deliveryNoteBody: z.string(),
  noticeTitle: z.string(),
  notices: z.array(apiGraduationSnapNoticeSchema),
  closingTitle: z.string(),
  closingText: z.string(),
  portfolioDescription: z.string(),
  portfolioClosingTitle: z.string(),
  portfolioImages: z.array(apiGraduationSnapImageSchema),
  /**
   * 저장할 때마다 1씩 오르는 버전. 아직 저장한 적이 없으면(기본 내용) 0이다.
   * 수정할 때 이 값을 `expectedVersion`으로 보내야 한다.
   */
  version: z.number().int().nonnegative(),
});

export type ApiGraduationSnap = z.infer<typeof apiGraduationSnapSchema>;

// 쓰기 입력 링크는 서버와 같이 http(s)만 받는다.
const httpUrlInput = z.url({ protocol: /^https?$/ });

// 쓰기 입력 이미지. 원본 픽셀 크기는 측정하지 못했으면 생략하거나 null로 보낸다.
export const apiGraduationSnapImageInputSchema = z.object({
  imageUrl: httpUrlInput,
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
});

export type ApiGraduationSnapImageInput = z.infer<
  typeof apiGraduationSnapImageInputSchema
>;

export const apiGraduationSnapPackageInputSchema = z.object({
  name: requiredText(L.packageNameMaxLength),
  // 비우거나 null이면 뱃지를 그리지 않는다.
  badge: optionalText(L.packageBadgeMaxLength).nullable().optional(),
  price: requiredText(L.packagePriceMaxLength),
  details: z
    .array(
      z.object({
        label: requiredText(L.packageDetailLabelMaxLength),
        value: requiredText(L.packageDetailValueMaxLength),
      }),
    )
    .max(L.packageDetailsMaxItems),
});

export type ApiGraduationSnapPackageInput = z.infer<
  typeof apiGraduationSnapPackageInputSchema
>;

const graduationSnapInputObjectSchema = z.object({
  title: requiredText(L.titleMaxLength),
  intro: requiredText(L.introMaxLength),
  applyStartDate: graduationSnapDateSchema,
  applyEndDate: graduationSnapDateSchema,
  shootStartDate: graduationSnapDateSchema,
  shootEndDate: graduationSnapDateSchema,
  applyUrl: httpUrlInput,
  applyButtonLabel: requiredText(L.applyButtonLabelMaxLength),
  contactUrl: httpUrlInput,
  posterImage: apiGraduationSnapImageInputSchema.nullable(),
  featureImage: apiGraduationSnapImageInputSchema.nullable(),
  credit: optionalText(L.creditMaxLength),
  packages: z
    .array(apiGraduationSnapPackageInputSchema)
    .max(L.packagesMaxItems),
  deliverySteps: z
    .array(
      z.object({
        title: requiredText(L.deliveryStepTitleMaxLength),
        body: requiredText(L.deliveryStepBodyMaxLength),
      }),
    )
    .max(L.deliveryStepsMaxItems),
  deliveryNoteTitle: optionalText(L.deliveryNoteTitleMaxLength),
  deliveryNoteBody: optionalText(L.deliveryNoteBodyMaxLength),
  noticeTitle: requiredText(L.noticeTitleMaxLength),
  notices: z
    .array(
      z.object({
        title: requiredText(L.noticeItemTitleMaxLength),
        bodyHtml: requiredText(L.noticeBodyHtmlInputMaxLength),
      }),
    )
    .max(L.noticesMaxItems),
  closingTitle: requiredText(L.closingTitleMaxLength),
  closingText: optionalText(L.closingTextMaxLength),
  portfolioDescription: optionalText(L.portfolioDescriptionMaxLength),
  portfolioClosingTitle: requiredText(L.portfolioClosingTitleMaxLength),
  portfolioImages: z
    .array(apiGraduationSnapImageInputSchema)
    .max(L.portfolioImagesMaxItems)
    .refine(
      (images) =>
        new Set(images.map((image) => image.imageUrl)).size === images.length,
      "같은 사진을 포트폴리오에 두 번 넣을 수 없습니다.",
    ),
});

const GRADUATION_SNAP_DATE_RANGES = [
  { start: "applyStartDate", end: "applyEndDate", label: "신청" },
  { start: "shootStartDate", end: "shootEndDate", label: "촬영" },
] as const;

/**
 * 바꿀 항목만 보낸다(목록 항목은 통째로 바꾼다).
 * 기간의 시작일과 종료일은 함께 보내야 한다 — 한쪽만 바꾸면 저장된 다른 쪽과 비교할 수 없다.
 *
 * `expectedVersion`에는 편집을 시작할 때 읽은 `version`을 그대로 보낸다. 그사이 다른 관리자가
 * 저장했으면 API가 409 `VERSION_CONFLICT`로 거절한다. 옛 폼으로 덮어쓰면 상대가 새로 올린 사진이
 * 지워질 수 있어서다.
 */
export const apiUpdateGraduationSnapInputSchema =
  graduationSnapInputObjectSchema
    .partial()
    .extend({ expectedVersion: z.number().int().nonnegative() })
    .superRefine((value, context) => {
      for (const range of GRADUATION_SNAP_DATE_RANGES) {
        const start = value[range.start];
        const end = value[range.end];
        if ((start === undefined) !== (end === undefined)) {
          context.addIssue({
            code: "custom",
            path: [start === undefined ? range.start : range.end],
            message: `${range.label} 시작일과 종료일은 함께 보내야 합니다.`,
          });
          continue;
        }
        if (start !== undefined && end !== undefined && start > end) {
          context.addIssue({
            code: "custom",
            path: [range.end],
            message: `${range.label} 종료일은 시작일보다 빠를 수 없습니다.`,
          });
        }
      }
    });

export type ApiUpdateGraduationSnapInput = z.infer<
  typeof apiUpdateGraduationSnapInputSchema
>;

/** 아직 저장한 적이 없을 때의 내용. 2026-12-15 시안 문구 그대로다. */
export const DEFAULT_GRADUATION_SNAP: ApiGraduationSnap = {
  title: "2026 졸업스냅 프로젝트",
  intro:
    "안녕하세요! 연세대학교 중앙사진동아리 연영회입니다.\n2026 졸업스냅 프로젝트에 대해 안내드립니다.",
  applyStartDate: "2026-12-15",
  applyEndDate: "2027-02-07",
  shootStartDate: "2026-12-21",
  shootEndDate: "2027-02-14",
  applyUrl: "https://forms.gle/cJpRG7UF4uC4RWWw8",
  applyButtonLabel: "졸업스냅 신청하기",
  contactUrl: "https://open.kakao.com/o/sQH3qXVi",
  posterImage: null,
  featureImage: null,
  credit: "김세헌(60기), 박주원(61기), 정석찬(61기)",
  packages: [
    {
      name: "1인 패키지",
      badge: null,
      price: "50,000원",
      details: [
        { label: "촬영 시간", value: "약 60분" },
        { label: "구성", value: "A컷 5장 + B컷 10장 + 원본 jpg" },
        { label: "비고", value: "지인 및 가족 동반 가능" },
      ],
    },
    {
      name: "2인 패키지",
      badge: "친구와 함께!",
      price: "80,000원",
      details: [
        { label: "촬영 시간", value: "약 100분" },
        { label: "구성", value: "A컷 10장 + B컷 20장 + 원본 jpg" },
        { label: "비고", value: "지인 및 가족 동반 가능" },
      ],
    },
  ],
  deliverySteps: [
    {
      title: "원본 제공",
      body: "촬영 당일 또는 익일 중으로 jpg 원본을 제공해드립니다.",
    },
    {
      title: "셀렉",
      body: "제공드린 jpg 원본에서 A컷, B컷을 선택해주시면 됩니다.",
    },
    {
      title: "편집본 제공",
      body: "셀렉이 완료된 후 2주 내외로 보정 · 편집하여 제공해드립니다.",
    },
    {
      title: "다운로드",
      body: "다운로드 유효기간은 3개월입니다.",
    },
  ],
  deliveryNoteTitle: "A컷 / B컷",
  deliveryNoteBody:
    "A컷은 색감 · 수평 · 피부정돈 등, B컷은 색감 · 수평 조정을 한 사진입니다. (리퀴파이는 연영회에서 진행하지 않습니다)",
  noticeTitle: "예약 전 확인해 주세요",
  notices: [
    {
      title: "학위복 대여 안내",
      bodyHtml:
        '<ul><li>학위복 대여는 <a href="https://www.yonsei.ac.kr/sc/254/subview.do?enc=Zm5jdDF8QEB8JTJGYmJzJTJGc2MlMkY1OCUyRjk0MzMxNiUyRmFydGNsVmlldy5kbyUzRg%3D%3D" target="_blank" rel="noopener noreferrer nofollow">여기</a>를 클릭하여 직접 대여해오시기를 부탁드립니다.</li></ul>',
    },
    {
      title: "예약 전 유의 사항",
      bodyHtml:
        "<ul><li>작가 매칭은 신청하신 일정을 고려하여 연결해드립니다.</li><li><strong>요금 납부</strong> 편집본을 최종 전달 받으신 후 작가님께 직접 납부해주시면 됩니다.</li><li><strong>우천 등 기상이변 시</strong> 촬영이 어려운 경우 1회 일정 변경이 가능합니다.</li><li>시간 준수 부탁드립니다! 부득이하게 늦는 경우 꼭 미리 알려주세요.</li></ul>",
    },
  ],
  closingTitle: "평생 기억에 남을 수 있도록 정성을 다해 담아드리겠습니다.",
  closingText: "감사합니다!",
  portfolioDescription: "연영회 포트레이트 작가들의 인물사진 포트폴리오",
  portfolioClosingTitle: "졸업의 순간을 연영회와 함께 남겨보세요",
  portfolioImages: [],
  version: 0,
};
