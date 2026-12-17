CREATE TABLE `issue_assignees` (
	`issue_node_id` text NOT NULL,
	`login` text NOT NULL,
	`name` text,
	`avatar_url` text,
	PRIMARY KEY(`issue_node_id`, `login`),
	FOREIGN KEY (`issue_node_id`) REFERENCES `issues`(`node_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `repo_poll_state` (
	`repo` text PRIMARY KEY NOT NULL,
	`last_attempt_at` integer,
	`last_success_at` integer,
	`last_change_at` integer,
	`last_full_at` integer,
	`last_error` text,
	`last_cost` integer
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `labels` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `closed_at` integer;--> statement-breakpoint
ALTER TABLE `issues` ADD `merged_at` integer;--> statement-breakpoint
ALTER TABLE `issues` ADD `is_draft` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `closing_refs` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `local_write_at` integer;