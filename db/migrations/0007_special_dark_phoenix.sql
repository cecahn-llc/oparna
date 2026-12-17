CREATE TABLE `views` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`tab` text NOT NULL,
	`name` text NOT NULL,
	`statuses` text DEFAULT '[]' NOT NULL,
	`owners` text DEFAULT '[]' NOT NULL,
	`boards` text DEFAULT '[]' NOT NULL,
	`group_by` text DEFAULT 'status' NOT NULL,
	`sort` text DEFAULT 'priority' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX `views_tab` ON `views` (`tab`);