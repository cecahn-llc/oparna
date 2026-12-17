CREATE TABLE `gaps` (
	`issue_node_id` text PRIMARY KEY NOT NULL,
	`repo` text NOT NULL,
	`first_seen_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`issue_node_id`) REFERENCES `issues`(`node_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gaps_repo` ON `gaps` (`repo`);--> statement-breakpoint
CREATE TABLE `reconciler_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`last_run_at` integer,
	`last_error` text,
	`last_cost` integer,
	`last_repo_count` integer
);
