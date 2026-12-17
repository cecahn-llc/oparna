CREATE TABLE `folders` (
	`path` text PRIMARY KEY NOT NULL,
	`added_at` integer DEFAULT (unixepoch()) NOT NULL
);
