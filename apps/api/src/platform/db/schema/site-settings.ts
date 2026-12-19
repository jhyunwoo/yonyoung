import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { nowTimestamp } from "./columns";

export const siteSettings = sqliteTable("site_settings", {
  id: text("id").primaryKey(),
  footerOpenChatUrl: text("footer_open_chat_url").notNull(),
  footerInstagramId: text("footer_instagram_id").notNull(),
  footerEmail: text("footer_email").notNull(),
  footerPhone: text("footer_phone").notNull(),
  footerAddress: text("footer_address").notNull(),
  donateBankName: text("donate_bank_name").notNull(),
  donateAccountNumber: text("donate_account_number").notNull(),
  donateAccountHolder: text("donate_account_holder").notNull(),
  // 홈 첫 화면 큰 카드에 보여 줄 대상. 기존 행은 지금 동작(최신 전시) 그대로다.
  homeHeroType: text("home_hero_type").default("latest_exhibition").notNull(),
  // homeHeroType이 activity일 때만 그 활동의 id
  homeHeroTargetId: text("home_hero_target_id"),
  // homeHeroType이 exhibition일 때 고른 전시 id 목록(JSON 배열 문자열, 보여 줄 순서대로)
  homeHeroExhibitionIds: text("home_hero_exhibition_ids")
    .default("[]")
    .notNull(),
  // homeHeroType이 custom일 때 고른 전시·활동·졸업스냅 목록(JSON 배열 문자열, 보여 줄 순서대로).
  // 항목은 { type: "exhibition" | "activity", id } 또는 { type: "graduation_snap" } 이다.
  homeHeroItems: text("home_hero_items").default("[]").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(nowTimestamp)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(nowTimestamp)
    .$onUpdate(() => new Date())
    .notNull(),
});
