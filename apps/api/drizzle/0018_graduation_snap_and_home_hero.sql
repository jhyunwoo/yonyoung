CREATE TABLE `graduation_snap_content` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`intro` text NOT NULL,
	`apply_start_date` text NOT NULL,
	`apply_end_date` text NOT NULL,
	`shoot_start_date` text NOT NULL,
	`shoot_end_date` text NOT NULL,
	`apply_url` text NOT NULL,
	`apply_button_label` text NOT NULL,
	`contact_url` text NOT NULL,
	`poster_image` text,
	`feature_image` text,
	`credit` text NOT NULL,
	`packages` text NOT NULL,
	`delivery_steps` text NOT NULL,
	`delivery_note_title` text NOT NULL,
	`delivery_note_body` text NOT NULL,
	`notice_title` text NOT NULL,
	`notices` text NOT NULL,
	`closing_title` text NOT NULL,
	`closing_text` text NOT NULL,
	`portfolio_description` text NOT NULL,
	`portfolio_closing_title` text NOT NULL,
	`portfolio_images` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `site_settings` ADD `home_hero_type` text DEFAULT 'latest_exhibition' NOT NULL;--> statement-breakpoint
ALTER TABLE `site_settings` ADD `home_hero_target_id` text;