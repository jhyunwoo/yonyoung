import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { nowTimestamp } from "./columns";

/**
 * 졸업스냅 안내·포트폴리오 페이지 내용. 사이트 설정처럼 행이 하나뿐인 싱글턴이다.
 * 목록(패키지·제공 단계·안내·사진)과 이미지 한 장(포스터·대표 사진)은 검증한 JSON 문자열로 저장한다.
 * 업로드 URL이 들어 있는 컬럼은 고아 정리(`lib/storage/orphan-sweep.ts`)의 참조 목록에도 있다.
 */
export const graduationSnapContent = sqliteTable("graduation_snap_content", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  intro: text("intro").notNull(),
  // YYYY-MM-DD
  applyStartDate: text("apply_start_date").notNull(),
  applyEndDate: text("apply_end_date").notNull(),
  shootStartDate: text("shoot_start_date").notNull(),
  shootEndDate: text("shoot_end_date").notNull(),
  applyUrl: text("apply_url").notNull(),
  applyButtonLabel: text("apply_button_label").notNull(),
  contactUrl: text("contact_url").notNull(),
  // JSON `{ imageUrl, width, height }` 또는 null
  posterImage: text("poster_image"),
  featureImage: text("feature_image"),
  credit: text("credit").notNull(),
  // JSON 배열
  packages: text("packages").notNull(),
  deliverySteps: text("delivery_steps").notNull(),
  deliveryNoteTitle: text("delivery_note_title").notNull(),
  deliveryNoteBody: text("delivery_note_body").notNull(),
  noticeTitle: text("notice_title").notNull(),
  notices: text("notices").notNull(),
  closingTitle: text("closing_title").notNull(),
  closingText: text("closing_text").notNull(),
  portfolioDescription: text("portfolio_description").notNull(),
  portfolioClosingTitle: text("portfolio_closing_title").notNull(),
  portfolioImages: text("portfolio_images").notNull(),
  // 낙관적 동시성 제어용. 처음 저장할 때 1, 저장할 때마다 1씩 오른다.
  version: integer("version").default(1).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .default(nowTimestamp)
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(nowTimestamp)
    .$onUpdate(() => new Date())
    .notNull(),
});
