CREATE TABLE `board_field_options` (
	`field_id` text NOT NULL,
	`option_id` text NOT NULL,
	`name` text NOT NULL,
	`colour` text,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`field_id`, `option_id`),
	FOREIGN KEY (`field_id`) REFERENCES `board_fields`(`field_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `board_fields` (
	`field_id` text PRIMARY KEY NOT NULL,
	`connection_id` integer NOT NULL,
	`name` text NOT NULL,
	`data_type` text NOT NULL,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `board_fields_connection` ON `board_fields` (`connection_id`);--> statement-breakpoint
CREATE TABLE `issues` (
	`node_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`repo` text,
	`number` integer,
	`title` text NOT NULL,
	`state` text,
	`state_reason` text,
	`url` text,
	`author` text,
	`updated_at` integer
);
--> statement-breakpoint
CREATE INDEX `issues_repo` ON `issues` (`repo`);--> statement-breakpoint
CREATE TABLE `item_assignees` (
	`item_id` text NOT NULL,
	`login` text NOT NULL,
	PRIMARY KEY(`item_id`, `login`),
	FOREIGN KEY (`item_id`) REFERENCES `project_items`(`item_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `item_field_values` (
	`item_id` text NOT NULL,
	`field_id` text NOT NULL,
	`option_id` text,
	`raw_value` text,
	`value_updated_at` integer,
	PRIMARY KEY(`item_id`, `field_id`),
	FOREIGN KEY (`item_id`) REFERENCES `project_items`(`item_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `poll_state` (
	`connection_id` integer PRIMARY KEY NOT NULL,
	`last_attempt_at` integer,
	`last_success_at` integer,
	`last_change_at` integer,
	`last_reconcile_at` integer,
	`last_error` text,
	`last_cost` integer,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `project_items` (
	`item_id` text PRIMARY KEY NOT NULL,
	`connection_id` integer NOT NULL,
	`issue_node_id` text,
	`item_type` text NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`updated_at` integer,
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`issue_node_id`) REFERENCES `issues`(`node_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `project_items_connection` ON `project_items` (`connection_id`);--> statement-breakpoint
CREATE INDEX `project_items_issue` ON `project_items` (`issue_node_id`);