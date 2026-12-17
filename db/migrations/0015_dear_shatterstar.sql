CREATE TABLE `repos` (
	`repo` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`last_commit_at` integer,
	`open_count` integer,
	`visibility` text DEFAULT 'auto' NOT NULL,
	`discovered_at` integer DEFAULT (unixepoch()) NOT NULL,
	`last_seen_at` integer DEFAULT (unixepoch()) NOT NULL
);
