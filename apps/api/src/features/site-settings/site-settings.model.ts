import type {
  ApiHomeHeroItem,
  ApiHomeHeroType,
} from "@yonyoung/contracts/site-settings";

export type SiteSettingsEntity = {
  footerOpenChatUrl: string;
  footerInstagramId: string;
  footerEmail: string;
  footerPhone: string;
  footerAddress: string;
  donateBankName: string;
  donateAccountNumber: string;
  donateAccountHolder: string;
  homeHeroType: ApiHomeHeroType;
  /** homeHeroType 이 activity 일 때 고른 활동 id, 아니면 null */
  homeHeroTargetId: string | null;
  /** homeHeroType 이 exhibition 일 때 고른 전시 id 목록(보여 줄 순서대로), 아니면 빈 목록 */
  homeHeroExhibitionIds: string[];
  /** homeHeroType 이 custom 일 때 고른 전시·활동·졸업스냅 목록(보여 줄 순서대로), 아니면 빈 목록 */
  homeHeroItems: ApiHomeHeroItem[];
};

export type SiteSettingsRepository = {
  getSiteSettings: () => Promise<SiteSettingsEntity>;
  updateSiteSettings: (
    input: Partial<{
      footerOpenChatUrl: string;
      footerInstagramId: string;
      footerEmail: string;
      footerPhone: string;
      footerAddress: string;
      donateBankName: string;
      donateAccountNumber: string;
      donateAccountHolder: string;
      homeHeroType: ApiHomeHeroType;
      homeHeroTargetId: string | null;
      homeHeroExhibitionIds: string[];
      homeHeroItems: ApiHomeHeroItem[];
    }>,
  ) => Promise<{
    /** 저장 직후 값 */
    settings: SiteSettingsEntity;
    /** 같은 트랜잭션에서 실제로 값이 바뀐 항목 (감사 로그용) */
    changedFields: (keyof SiteSettingsEntity)[];
  }>;
};
