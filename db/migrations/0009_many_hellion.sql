CREATE TABLE `avatars` (
	`login` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`bytes` blob NOT NULL,
	`content_type` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `item_assignees` ADD `avatar_url` text;