CREATE TABLE `write_failures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` text NOT NULL,
	`what` text NOT NULL,
	`attempted` text,
	`error` text NOT NULL,
	`at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `write_failures_item` ON `write_failures` (`item_id`);