ALTER TABLE `issues` ADD `parent_node_id` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `sub_issues_total` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `issues` ADD `sub_issues_completed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `issues_parent` ON `issues` (`parent_node_id`);