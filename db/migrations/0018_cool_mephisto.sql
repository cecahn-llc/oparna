CREATE TABLE `remote_starts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`repo` text NOT NULL,
	`at` integer DEFAULT (unixepoch()) NOT NULL,
	`worktree` integer DEFAULT false NOT NULL,
	`session` text NOT NULL,
	`url` text
);
--> statement-breakpoint
CREATE INDEX `remote_starts_repo_at` ON `remote_starts` (`repo`,`at`);