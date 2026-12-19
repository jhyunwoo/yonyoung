import { z } from "../../shared/openapi/zod";
import {
  httpUrlInputField,
  phoneNumberField,
  urlField,
} from "../../shared/openapi/field-builders";
import { DEFAULT_SITE_SETTINGS } from "@yonyoung/contracts";
import {
  HOME_HERO_EXHIBITION_MAX,
  HOME_HERO_ITEM_MAX,
  HOME_HERO_TYPES,
  validateHomeHeroInput,
} from "@yonyoung/contracts/site-settings";

const ApiInstagramIdFieldSchema = z
  .string()
  .trim()
  .min(1, "인스타그램 아이디는 비워둘 수 없습니다.")
  .regex(
    /^@?[A-Za-z0-9._]+$/,
    "인스타그램 아이디는 영문, 숫자, 점(.), 밑줄(_)만 사용할 수 있습니다.",
  );

/** 직접 고르기(custom) 목록의 한 항목. 졸업스냅은 하나뿐이라 id 가 없다. */
const homeHeroItemSchemaWith = (id: z.ZodType<string>) =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("exhibition"), id }),
    z.object({ type: z.literal("activity"), id }),
    z.object({ type: z.literal("graduation_snap") }),
  ]);

const ApiHomeHeroItemSchema = homeHeroItemSchemaWith(z.string()).openapi(
  "ApiHomeHeroItem",
  {
    description:
      "홈 히어로 직접 고르기 항목. exhibition/activity 는 전시·활동 id 를, graduation_snap 은 id 없이 쓴다",
    example: { type: "graduation_snap" },
  },
);

export const ApiSiteSettingsSchema = z
  .object({
    footerOpenChatUrl: urlField(
      "footer 오픈 카톡방 링크",
      DEFAULT_SITE_SETTINGS.footerOpenChatUrl,
    ),
    footerInstagramId: ApiInstagramIdFieldSchema.openapi({
      description: "footer 인스타그램 아이디 (@ 제외 저장 권장)",
      example: DEFAULT_SITE_SETTINGS.footerInstagramId,
    }),
    footerEmail: z
      .string()
      .trim()
      .email("이메일 형식이 올바르지 않습니다.")
      .openapi({
        description: "footer 이메일 주소",
        example: DEFAULT_SITE_SETTINGS.footerEmail,
      }),
    footerPhone: phoneNumberField(
      "footer 전화번호",
      DEFAULT_SITE_SETTINGS.footerPhone,
    ),
    footerAddress: z
      .string()
      .trim()
      .min(1, "주소는 비워둘 수 없습니다.")
      .openapi({
        description: "footer 주소",
        example: DEFAULT_SITE_SETTINGS.footerAddress,
      }),
    donateBankName: z
      .string()
      .trim()
      .min(1, "은행명은 비워둘 수 없습니다.")
      .openapi({
        description: "/donate 페이지 후원 계좌 은행명",
        example: DEFAULT_SITE_SETTINGS.donateBankName,
      }),
    donateAccountNumber: z
      .string()
      .trim()
      .min(1, "계좌번호는 비워둘 수 없습니다.")
      .openapi({
        description: "/donate 페이지 후원 계좌번호",
        example: DEFAULT_SITE_SETTINGS.donateAccountNumber,
      }),
    donateAccountHolder: z
      .string()
      .trim()
      .min(1, "예금주는 비워둘 수 없습니다.")
      .openapi({
        description: "/donate 페이지 후원 계좌 예금주",
        example: DEFAULT_SITE_SETTINGS.donateAccountHolder,
      }),
    homeHeroType: z.enum(HOME_HERO_TYPES).openapi({
      description:
        "홈 첫 화면(히어로)에 보여 줄 것. latest_exhibition=가장 최근 전시, exhibition=고른 전시 여러 개(차례로 넘어간다), activity=고른 활동, graduation_snap=졸업스냅 프로젝트, custom=전시·활동·졸업스냅을 섞어 고른 목록(차례로 넘어간다). 관리자 화면은 latest_exhibition 과 custom 만 저장한다",
      example: DEFAULT_SITE_SETTINGS.homeHeroType,
    }),
    homeHeroTargetId: z.string().nullable().openapi({
      description:
        "homeHeroType 이 activity 일 때 고른 활동 id. 그 밖에는 null. 대상이 나중에 지워지면 웹은 최근 전시를 보여 준다",
      example: null,
    }),
    homeHeroExhibitionIds: z.array(z.string()).openapi({
      description:
        "homeHeroType 이 exhibition 일 때 고른 전시 id 목록(보여 줄 순서대로). 그 밖에는 빈 목록. 지워진 전시는 웹이 건너뛰고, 하나도 남지 않으면 최근 전시를 보여 준다",
      example: [],
    }),
    homeHeroItems: z.array(ApiHomeHeroItemSchema).openapi({
      description:
        "homeHeroType 이 custom 일 때 고른 전시·활동·졸업스냅 목록(보여 줄 순서대로). 그 밖에는 빈 목록. 불러오지 못한 항목은 웹이 건너뛰고, 하나도 남지 않으면 최근 전시를 보여 준다",
      example: [],
    }),
  })
  .openapi("ApiSiteSettings");

/**
 * 바꿀 항목만 보낸다. 홈 히어로 종류와 대상은 함께 보내야 하고, activity 이면 대상 id가,
 * exhibition 이면 전시 id 목록이, custom 이면 직접 고르기 목록이 있어야 한다(실제로 있는지는
 * 라우트가 확인한다).
 */
export const ApiUpdateSiteSettingsSchema = ApiSiteSettingsSchema.partial()
  .extend({
    footerOpenChatUrl: httpUrlInputField(
      "footer 오픈 카톡방 링크",
      DEFAULT_SITE_SETTINGS.footerOpenChatUrl,
    ).optional(),
    homeHeroTargetId: z.string().uuid().nullable().optional().openapi({
      description:
        "homeHeroType 이 activity 이면 활동 id, 그 밖에는 null. homeHeroType 과 함께 보낸다",
      example: null,
    }),
    homeHeroExhibitionIds: z
      .array(z.string().uuid())
      .max(HOME_HERO_EXHIBITION_MAX, {
        message: `홈 히어로 전시는 최대 ${HOME_HERO_EXHIBITION_MAX}개까지 고를 수 있습니다.`,
      })
      .optional()
      .openapi({
        description: `homeHeroType 이 exhibition 이면 전시 id 목록(1~${HOME_HERO_EXHIBITION_MAX}개, 보여 줄 순서대로, 중복 없이). 그 밖에는 보내지 않거나 빈 목록. homeHeroType 과 함께 보낸다`,
        example: [],
      }),
    homeHeroItems: z
      .array(homeHeroItemSchemaWith(z.string().uuid()))
      .max(HOME_HERO_ITEM_MAX, {
        message: `홈 히어로는 최대 ${HOME_HERO_ITEM_MAX}개까지 고를 수 있습니다.`,
      })
      .optional()
      .openapi({
        description: `homeHeroType 이 custom 이면 전시·활동·졸업스냅 목록(1~${HOME_HERO_ITEM_MAX}개, 보여 줄 순서대로, 같은 항목 두 번 없이). 그 밖에는 보내지 않거나 빈 목록. homeHeroType 과 함께 보낸다`,
        example: [{ type: "graduation_snap" }],
      }),
  })
  .superRefine(validateHomeHeroInput)
  .openapi("ApiUpdateSiteSettingsInput");
