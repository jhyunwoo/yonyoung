import { z } from "../../shared/openapi/zod";
import {
  DEFAULT_GRADUATION_SNAP,
  GRADUATION_SNAP_LIMITS,
  isGraduationSnapDate,
} from "@yonyoung/contracts/graduation-snap";
import {
  httpUrlInputField,
  imageDimensionField,
  urlField,
} from "../../shared/openapi/field-builders";

const L = GRADUATION_SNAP_LIMITS;
const EXAMPLE_IMAGE_URL =
  "https://api.yonyoung.example/api/public/media/graduation-snap/user-1/image/poster.jpg?sig=abc";

const textField = (description: string, example: string) =>
  z.string().openapi({ description, example });

/** 비울 수 없는 쓰기 입력 문구 */
const requiredTextInput = (
  description: string,
  example: string,
  maxLength: number,
) =>
  z
    .string()
    .trim()
    .min(1, `${description}은(는) 비워둘 수 없습니다.`)
    .max(maxLength, `${description}은(는) ${maxLength}자 이하여야 합니다.`)
    .openapi({ description, example });

/** 비우면 공개 페이지가 그 줄을 그리지 않는 보조 문구 */
const optionalTextInput = (
  description: string,
  example: string,
  maxLength: number,
) =>
  z
    .string()
    .trim()
    .max(maxLength, `${description}은(는) ${maxLength}자 이하여야 합니다.`)
    .openapi({ description: `${description} (비우면 표시하지 않음)`, example });

const dateInput = (description: string, example: string) =>
  z
    .string()
    .refine(
      isGraduationSnapDate,
      "날짜는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.",
    )
    .openapi({ description: `${description} (YYYY-MM-DD)`, example });

export const ApiGraduationSnapImageSchema = z
  .object({
    imageUrl: urlField("이미지 공개 URL", EXAMPLE_IMAGE_URL),
    width: imageDimensionField(
      "원본 이미지 가로 픽셀 (측정 실패 시 null)",
      1448,
    ),
    height: imageDimensionField(
      "원본 이미지 세로 픽셀 (측정 실패 시 null)",
      1920,
    ),
  })
  .openapi("ApiGraduationSnapImage");

const ApiGraduationSnapPackageSchema = z
  .object({
    name: textField("패키지 이름", "2인 패키지"),
    badge: z.string().nullable().openapi({
      description: "패키지 이름 옆 강조 문구 (없으면 null)",
      example: "친구와 함께!",
    }),
    price: textField("가격 표기", "80,000원"),
    details: z
      .array(
        z.object({
          label: textField("항목 이름", "촬영 시간"),
          value: textField("항목 내용", "약 100분"),
        }),
      )
      .openapi({ description: "패키지 세부 항목 (순서대로 표시)" }),
  })
  .openapi("ApiGraduationSnapPackage");

const ApiGraduationSnapDeliveryStepSchema = z
  .object({
    title: textField("단계 제목", "원본 제공"),
    body: textField(
      "단계 설명",
      "촬영 당일 또는 익일 중으로 jpg 원본을 제공해드립니다.",
    ),
  })
  .openapi("ApiGraduationSnapDeliveryStep");

const ApiGraduationSnapNoticeSchema = z
  .object({
    title: textField("안내 카드 제목", "학위복 대여 안내"),
    bodyHtml: textField(
      "안내 카드 본문 리치텍스트 HTML",
      "<ul><li>시간 준수 부탁드립니다!</li></ul>",
    ),
  })
  .openapi("ApiGraduationSnapNotice");

export const ApiGraduationSnapSchema = z
  .object({
    title: textField("페이지 제목", DEFAULT_GRADUATION_SNAP.title),
    intro: textField(
      "제목 아래 인사말 (여러 줄 일반 텍스트)",
      DEFAULT_GRADUATION_SNAP.intro,
    ),
    applyStartDate: textField(
      "신청 시작일 (YYYY-MM-DD)",
      DEFAULT_GRADUATION_SNAP.applyStartDate,
    ),
    applyEndDate: textField(
      "신청 마감일 (YYYY-MM-DD). 이날이 지나면 공개 페이지가 신청 마감으로 표시한다",
      DEFAULT_GRADUATION_SNAP.applyEndDate,
    ),
    shootStartDate: textField(
      "촬영 시작일 (YYYY-MM-DD)",
      DEFAULT_GRADUATION_SNAP.shootStartDate,
    ),
    shootEndDate: textField(
      "촬영 종료일 (YYYY-MM-DD)",
      DEFAULT_GRADUATION_SNAP.shootEndDate,
    ),
    applyUrl: urlField("신청 폼 링크", DEFAULT_GRADUATION_SNAP.applyUrl),
    applyButtonLabel: textField(
      "신청 버튼 문구",
      DEFAULT_GRADUATION_SNAP.applyButtonLabel,
    ),
    contactUrl: urlField(
      "문의 링크 (카카오톡 오픈채팅)",
      DEFAULT_GRADUATION_SNAP.contactUrl,
    ),
    posterImage: ApiGraduationSnapImageSchema.nullable().openapi({
      description: "4:5 포스터 이미지 (없으면 null)",
    }),
    featureImage: ApiGraduationSnapImageSchema.nullable().openapi({
      description: "포트폴리오로 가는 대표 사진 (없으면 null)",
    }),
    credit: textField("작가 표기 한 줄", DEFAULT_GRADUATION_SNAP.credit),
    packages: z
      .array(ApiGraduationSnapPackageSchema)
      .openapi({ description: "패키지 카드 목록 (순서대로 표시)" }),
    deliverySteps: z
      .array(ApiGraduationSnapDeliveryStepSchema)
      .openapi({ description: "사진 제공 단계 (순서대로 번호를 붙여 표시)" }),
    deliveryNoteTitle: textField(
      "사진 제공 안내 아래 설명 상자 제목",
      DEFAULT_GRADUATION_SNAP.deliveryNoteTitle,
    ),
    deliveryNoteBody: textField(
      "사진 제공 안내 아래 설명 상자 본문",
      DEFAULT_GRADUATION_SNAP.deliveryNoteBody,
    ),
    noticeTitle: textField(
      "안내 카드 섹션 제목",
      DEFAULT_GRADUATION_SNAP.noticeTitle,
    ),
    notices: z
      .array(ApiGraduationSnapNoticeSchema)
      .openapi({ description: "안내 카드 목록 (순서대로 표시)" }),
    closingTitle: textField(
      "안내 페이지 마지막 인사 제목",
      DEFAULT_GRADUATION_SNAP.closingTitle,
    ),
    closingText: textField(
      "안내 페이지 마지막 인사 본문",
      DEFAULT_GRADUATION_SNAP.closingText,
    ),
    portfolioDescription: textField(
      "포트폴리오 페이지 제목 아래 설명",
      DEFAULT_GRADUATION_SNAP.portfolioDescription,
    ),
    portfolioClosingTitle: textField(
      "포트폴리오 페이지 마지막 신청 안내 제목",
      DEFAULT_GRADUATION_SNAP.portfolioClosingTitle,
    ),
    portfolioImages: z
      .array(ApiGraduationSnapImageSchema)
      .openapi({ description: "포트폴리오 사진 (순서대로 표시)" }),
    version: z.number().int().nonnegative().openapi({
      description:
        "저장할 때마다 1씩 오르는 버전. 아직 저장한 적이 없으면 0. 수정할 때 expectedVersion 으로 보낸다",
      example: 3,
    }),
  })
  .openapi("ApiGraduationSnap");

const ApiGraduationSnapImageInputSchema = z
  .object({
    imageUrl: httpUrlInputField("업로드한 이미지 공개 URL", EXAMPLE_IMAGE_URL),
    width: z.number().int().positive().nullable().optional().openapi({
      description: "원본 이미지 가로 픽셀 (측정 실패 시 생략 또는 null)",
      example: 1448,
    }),
    height: z.number().int().positive().nullable().optional().openapi({
      description: "원본 이미지 세로 픽셀 (측정 실패 시 생략 또는 null)",
      example: 1920,
    }),
  })
  .strict()
  .openapi("ApiGraduationSnapImageInput");

const ApiGraduationSnapPackageInputSchema = z
  .object({
    name: requiredTextInput(
      "패키지 이름",
      "2인 패키지",
      L.packageNameMaxLength,
    ),
    badge: optionalTextInput(
      "패키지 강조 문구",
      "친구와 함께!",
      L.packageBadgeMaxLength,
    )
      .nullable()
      .optional(),
    price: requiredTextInput("가격", "80,000원", L.packagePriceMaxLength),
    details: z
      .array(
        z
          .object({
            label: requiredTextInput(
              "항목 이름",
              "촬영 시간",
              L.packageDetailLabelMaxLength,
            ),
            value: requiredTextInput(
              "항목 내용",
              "약 100분",
              L.packageDetailValueMaxLength,
            ),
          })
          .strict(),
      )
      .max(
        L.packageDetailsMaxItems,
        `패키지 세부 항목은 최대 ${L.packageDetailsMaxItems}개까지 넣을 수 있습니다.`,
      ),
  })
  .strict()
  .openapi("ApiGraduationSnapPackageInput");

const GraduationSnapInputObjectSchema = z.object({
  title: requiredTextInput(
    "제목",
    DEFAULT_GRADUATION_SNAP.title,
    L.titleMaxLength,
  ),
  intro: requiredTextInput(
    "인사말",
    DEFAULT_GRADUATION_SNAP.intro,
    L.introMaxLength,
  ),
  applyStartDate: dateInput(
    "신청 시작일",
    DEFAULT_GRADUATION_SNAP.applyStartDate,
  ),
  applyEndDate: dateInput("신청 마감일", DEFAULT_GRADUATION_SNAP.applyEndDate),
  shootStartDate: dateInput(
    "촬영 시작일",
    DEFAULT_GRADUATION_SNAP.shootStartDate,
  ),
  shootEndDate: dateInput("촬영 종료일", DEFAULT_GRADUATION_SNAP.shootEndDate),
  applyUrl: httpUrlInputField("신청 폼 링크", DEFAULT_GRADUATION_SNAP.applyUrl),
  applyButtonLabel: requiredTextInput(
    "신청 버튼 문구",
    DEFAULT_GRADUATION_SNAP.applyButtonLabel,
    L.applyButtonLabelMaxLength,
  ),
  contactUrl: httpUrlInputField(
    "문의 링크",
    DEFAULT_GRADUATION_SNAP.contactUrl,
  ),
  posterImage: ApiGraduationSnapImageInputSchema.nullable().openapi({
    description: "포스터 이미지. 지우려면 null",
  }),
  featureImage: ApiGraduationSnapImageInputSchema.nullable().openapi({
    description: "포트폴리오 대표 사진. 지우려면 null",
  }),
  credit: optionalTextInput(
    "작가 표기",
    DEFAULT_GRADUATION_SNAP.credit,
    L.creditMaxLength,
  ),
  packages: z
    .array(ApiGraduationSnapPackageInputSchema)
    .max(
      L.packagesMaxItems,
      `패키지는 최대 ${L.packagesMaxItems}개까지 넣을 수 있습니다.`,
    )
    .openapi({ description: "패키지 카드 목록 전체 (순서대로)" }),
  deliverySteps: z
    .array(
      z
        .object({
          title: requiredTextInput(
            "단계 제목",
            "원본 제공",
            L.deliveryStepTitleMaxLength,
          ),
          body: requiredTextInput(
            "단계 설명",
            "촬영 당일 또는 익일 중으로 jpg 원본을 제공해드립니다.",
            L.deliveryStepBodyMaxLength,
          ),
        })
        .strict(),
    )
    .max(
      L.deliveryStepsMaxItems,
      `사진 제공 단계는 최대 ${L.deliveryStepsMaxItems}개까지 넣을 수 있습니다.`,
    )
    .openapi({ description: "사진 제공 단계 전체 (순서대로)" }),
  deliveryNoteTitle: optionalTextInput(
    "설명 상자 제목",
    DEFAULT_GRADUATION_SNAP.deliveryNoteTitle,
    L.deliveryNoteTitleMaxLength,
  ),
  deliveryNoteBody: optionalTextInput(
    "설명 상자 본문",
    DEFAULT_GRADUATION_SNAP.deliveryNoteBody,
    L.deliveryNoteBodyMaxLength,
  ),
  noticeTitle: requiredTextInput(
    "안내 섹션 제목",
    DEFAULT_GRADUATION_SNAP.noticeTitle,
    L.noticeTitleMaxLength,
  ),
  notices: z
    .array(
      z
        .object({
          title: requiredTextInput(
            "안내 카드 제목",
            "학위복 대여 안내",
            L.noticeItemTitleMaxLength,
          ),
          // 저장 한도(noticeBodyHtmlMaxLength)는 라우트가 sanitize한 결과로 검사한다.
          bodyHtml: requiredTextInput(
            "안내 카드 본문 리치텍스트 HTML",
            "<ul><li>시간 준수 부탁드립니다!</li></ul>",
            L.noticeBodyHtmlInputMaxLength,
          ),
        })
        .strict(),
    )
    .max(
      L.noticesMaxItems,
      `안내 카드는 최대 ${L.noticesMaxItems}개까지 넣을 수 있습니다.`,
    )
    .openapi({ description: "안내 카드 목록 전체 (순서대로)" }),
  closingTitle: requiredTextInput(
    "마지막 인사 제목",
    DEFAULT_GRADUATION_SNAP.closingTitle,
    L.closingTitleMaxLength,
  ),
  closingText: optionalTextInput(
    "마지막 인사 본문",
    DEFAULT_GRADUATION_SNAP.closingText,
    L.closingTextMaxLength,
  ),
  portfolioDescription: optionalTextInput(
    "포트폴리오 설명",
    DEFAULT_GRADUATION_SNAP.portfolioDescription,
    L.portfolioDescriptionMaxLength,
  ),
  portfolioClosingTitle: requiredTextInput(
    "포트폴리오 마지막 안내 제목",
    DEFAULT_GRADUATION_SNAP.portfolioClosingTitle,
    L.portfolioClosingTitleMaxLength,
  ),
  portfolioImages: z
    .array(ApiGraduationSnapImageInputSchema)
    .max(
      L.portfolioImagesMaxItems,
      `포트폴리오 사진은 최대 ${L.portfolioImagesMaxItems}장까지 넣을 수 있습니다.`,
    )
    .refine(
      (images) =>
        new Set(images.map((image) => image.imageUrl)).size === images.length,
      { message: "같은 사진을 포트폴리오에 두 번 넣을 수 없습니다." },
    )
    .openapi({ description: "포트폴리오 사진 전체 (순서대로)" }),
});

const GRADUATION_SNAP_DATE_RANGES = [
  { start: "applyStartDate", end: "applyEndDate", label: "신청" },
  { start: "shootStartDate", end: "shootEndDate", label: "촬영" },
] as const;

/**
 * 바꿀 항목만 보낸다. 목록(패키지·단계·안내·사진)은 항목 단위가 아니라 통째로 바꾼다.
 * 기간의 시작일과 종료일은 함께 보내야 한다 — 한쪽만 바꾸면 저장된 다른 쪽과 비교할 수 없다.
 * `expectedVersion` 이 저장된 version 과 다르면 저장하지 않고 409 VERSION_CONFLICT 다.
 */
export const ApiUpdateGraduationSnapSchema =
  GraduationSnapInputObjectSchema.partial()
    .extend({
      expectedVersion: z.number().int().nonnegative().openapi({
        description:
          "편집을 시작할 때 읽은 version. 아직 저장한 적이 없으면 0. 그사이 다른 사람이 저장했으면 409",
        example: 3,
      }),
    })
    .strict()
    .superRefine((value, context) => {
      for (const range of GRADUATION_SNAP_DATE_RANGES) {
        const start = value[range.start];
        const end = value[range.end];
        if ((start === undefined) !== (end === undefined)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [start === undefined ? range.start : range.end],
            message: `${range.label} 시작일과 종료일은 함께 보내야 합니다.`,
          });
          continue;
        }
        if (start !== undefined && end !== undefined && start > end) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: [range.end],
            message: `${range.label} 종료일은 시작일보다 빠를 수 없습니다.`,
          });
        }
      }
    })
    .openapi("ApiUpdateGraduationSnapInput");
