ALTER TABLE `site_settings` ADD `home_hero_exhibition_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- 전시를 하나 고른 기존 설정은 새 목록으로 옮긴다. home_hero_target_id 는 이제 활동만 쓴다.
UPDATE `site_settings` SET `home_hero_exhibition_ids` = json_array(`home_hero_target_id`), `home_hero_target_id` = NULL WHERE `home_hero_type` = 'exhibition' AND `home_hero_target_id` IS NOT NULL;
