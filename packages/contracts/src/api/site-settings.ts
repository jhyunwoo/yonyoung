import { z } from "zod";

const donateAccountNumberRegex = /^[0-9-]+$/;

/**
 * 홈 첫 화면(히어로)에 무엇을 보여 줄지.
 * - latest_exhibition: 가장 최근 전시 (기본)
 * - exhibition / activity: 고른 전시·활동 하나 (homeHeroTargetId 필요)
 * - graduation_snap: 졸업스냅 프로젝트
 */
export const HOME_HERO_TYPES = [
  "latest_exhibition",
  "exhibition",
  "activity",
  "graduation_snap",
] as const;

export const apiHomeHeroTypeSchema = z.enum(HOME_HERO_TYPES);

export type ApiHomeHeroType = z.infer<typeof apiHomeHeroTypeSchema>;

/** 대상(전시·활동 id)이 있어야 하는 히어로 종류인지. */
export const homeHeroTypeNeedsTarget = (type: ApiHomeHeroType): boolean =>
  type === "exhibition" || type === "activity";

const siteSettingsFieldsSchema = z.object({
  footerOpenChatUrl: z.url(),
  footerInstagramId: z.string(),
  footerEmail: z.string().email(),
  footerPhone: z.string(),
  footerAddress: z.string(),
  donateBankName: z.string(),
  donateAccountNumber: z
    .string()
    .trim()
    .max(50, { message: "계좌번호는 최대 50자까지 입력할 수 있습니다." })
    .regex(donateAccountNumberRegex, {
      message: "계좌번호는 숫자와 -만 입력할 수 있습니다.",
    }),
  donateAccountHolder: z.string(),
});

export const apiSiteSettingsSchema = siteSettingsFieldsSchema.extend({
  // 이 필드가 생기기 전의 API 응답도 읽을 수 있도록 기본값을 둔다.
  homeHeroType: apiHomeHeroTypeSchema.default("latest_exhibition"),
  homeHeroTargetId: z.string().nullable().default(null),
});

export type ApiSiteSettings = z.infer<typeof apiSiteSettingsSchema>;

/**
 * 히어로 종류와 대상은 함께 보낸다. 전시·활동이면 대상 id가 있어야 하고, 아니면 null이어야 한다.
 * (대상이 실제로 있는지는 서버가 저장할 때 확인한다.)
 */
export const validateHomeHeroInput = (
  value: { homeHeroType?: ApiHomeHeroType; homeHeroTargetId?: string | null },
  context: z.RefinementCtx,
) => {
  const { homeHeroType, homeHeroTargetId } = value;
  if ((homeHeroType === undefined) !== (homeHeroTargetId === undefined)) {
    context.addIssue({
      code: "custom",
      path: [homeHeroType === undefined ? "homeHeroType" : "homeHeroTargetId"],
      message: "홈 히어로 종류와 대상은 함께 보내야 합니다.",
    });
    return;
  }
  if (homeHeroType === undefined) {
    return;
  }
  if (homeHeroTypeNeedsTarget(homeHeroType) && !homeHeroTargetId) {
    context.addIssue({
      code: "custom",
      path: ["homeHeroTargetId"],
      message: "홈 히어로로 보여 줄 전시나 활동을 골라야 합니다.",
    });
  }
  if (!homeHeroTypeNeedsTarget(homeHeroType) && homeHeroTargetId !== null) {
    context.addIssue({
      code: "custom",
      path: ["homeHeroTargetId"],
      message: "이 홈 히어로 종류에는 대상을 지정할 수 없습니다.",
    });
  }
};

// partial()이 기본값을 끼워 넣지 않도록 기본값 없는 필드로 수정 입력을 만든다.
export const apiUpdateSiteSettingsInputSchema = siteSettingsFieldsSchema
  .extend({
    homeHeroType: apiHomeHeroTypeSchema,
    // 전시·활동 id는 UUID다(API와 같은 규칙). 응답 스키마는 읽기만 하므로 문자열이면 받는다.
    homeHeroTargetId: z.uuid().nullable(),
  })
  .partial()
  .superRefine(validateHomeHeroInput);

export type ApiUpdateSiteSettingsInput = Partial<ApiSiteSettings>;

export const DEFAULT_SITE_SETTINGS: ApiSiteSettings = {
  footerOpenChatUrl: "https://open.kakao.com/o/snVWZ4th",
  footerInstagramId: "yonyongpage",
  footerEmail: "kimse0604@naver.com",
  footerPhone: "010-6814-1800",
  footerAddress: "서울특별시 서대문구 연희로 50 연세대학교 대강당 nn호",
  donateBankName: "예시은행",
  donateAccountNumber: "123-456-789012",
  donateAccountHolder: "연영회",
  homeHeroType: "latest_exhibition",
  homeHeroTargetId: null,
};
