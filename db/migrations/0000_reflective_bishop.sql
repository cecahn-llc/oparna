CREATE TABLE `connection_repos` (
	`connection_id` integer NOT NULL,
	`repo` text NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`connection_id`, `repo`),
	FOREIGN KEY (`connection_id`) REFERENCES `connections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `connection_repos_repo` ON `connection_repos` (`repo`);--> statement-breakpoint
CREATE TABLE `connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner` text NOT NULL,
	`owner_type` text NOT NULL,
	`number` integer NOT NULL,
	`project_node_id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`connected_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connections_owner_number` ON `connections` (`owner`,`number`);--> statement-breakpoint
CREATE TABLE `repo_colours` (
	`repo` text PRIMARY KEY NOT NULL,
	`hue` integer NOT NULL
);
