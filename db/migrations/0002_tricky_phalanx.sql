CREATE TABLE `canonical_statuses` (
	`tab` text NOT NULL,
	`name` text NOT NULL,
	`family` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`tab`, `name`)
);
--> statement-breakpoint
CREATE TABLE `status_mapping` (
	`field_id` text NOT NULL,
	`option_id` text NOT NULL,
	`canonical` text,
	`mapped_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`field_id`, `option_id`)
);
