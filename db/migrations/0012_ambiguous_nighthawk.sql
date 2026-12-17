DROP INDEX `views_name`;--> statement-breakpoint
ALTER TABLE `views` ADD `connection_id` integer NOT NULL REFERENCES connections(id);--> statement-breakpoint
CREATE INDEX `views_board` ON `views` (`connection_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `views_board_name` ON `views` (`connection_id`,`name`);