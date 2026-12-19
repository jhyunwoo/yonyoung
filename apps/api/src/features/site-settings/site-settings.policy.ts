import type { z } from "zod";
import { can } from "../../shared/authorization/policy";
import type { Role } from "../../shared/authorization/types";
import type { ApiUpdateSiteSettingsSchema } from "./site-settings.contract";

export const canUpdateSiteSettings = (role: Role): boolean =>
  can(role, "site_setting", "update");

export const normalizeInstagramId = (value: string): string =>
  value.trim().replace(/^@+/, "");

export const normalizeSiteSettingsPatch = (
  body: z.output<typeof ApiUpdateSiteSettingsSchema>,
) => ({
  ...body,
  ...(body.footerInstagramId !== undefined
    ? { footerInstagramId: normalizeInstagramId(body.footerInstagramId) }
    : {}),
  // 종류를 바꾸면 전시 목록·직접 고르기 목록도 함께 정한다. 그 목록을 쓰지 않는 종류는 목록을
  // 비운다(보내지 않아도 된다).
  ...(body.homeHeroType !== undefined
    ? {
        homeHeroExhibitionIds:
          body.homeHeroType === "exhibition"
            ? (body.homeHeroExhibitionIds ?? [])
            : [],
        homeHeroItems:
          body.homeHeroType === "custom" ? (body.homeHeroItems ?? []) : [],
      }
    : {}),
});
