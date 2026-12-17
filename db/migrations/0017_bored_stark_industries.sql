-- #75: drop the board schema. Children before parents, so no DROP's implicit DELETE has a cascade to run.
-- write_failures is emptied (board-era rows are keyed on project item ids) and re-keyed on issue node ids.
DELETE FROM `write_failures`;--> statement-breakpoint
ALTER TABLE `write_failures` RENAME COLUMN "item_id" TO "issue_node_id";--> statement-breakpoint
DROP INDEX `write_failures_item`;--> statement-breakpoint
CREATE INDEX `write_failures_issue` ON `write_failures` (`issue_node_id`);--> statement-breakpoint
DROP TABLE `item_field_values`;--> statement-breakpoint
DROP TABLE `item_assignees`;--> statement-breakpoint
DROP TABLE `project_items`;--> statement-breakpoint
DROP TABLE `gaps`;--> statement-breakpoint
DROP TABLE `views`;--> statement-breakpoint
DROP TABLE `poll_state`;--> statement-breakpoint
DROP TABLE `board_field_options`;--> statement-breakpoint
DROP TABLE `board_fields`;--> statement-breakpoint
DROP TABLE `connection_repos`;--> statement-breakpoint
DROP TABLE `connections`;--> statement-breakpoint
DROP TABLE `reconciler_state`;
