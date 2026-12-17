-- Views are re-keyed from tab to board, and the existing rows are DELETED rather than migrated.
--
-- Hand-added: drizzle-kit generates schema changes, not data ones, so this line will never be
-- regenerated and must survive any future edit of this file.
--
-- There were four rows, named for a work/personal split and an "everything" view. They are not
-- seeds — they were edited, and what they encode is a work vs personal split hand-rolled out of view
-- names and repo grouping, because the board axis had no UI.
-- That intent is exactly what the board picker now delivers natively, so it survives in the product
-- even though the rows do not. Guessing which board a board-less view belonged to would be more
-- code, more risk, and would preserve nothing a person actually chose.
--
-- `listViews` re-seeds per board on first read, so the app is never view-less: the next render of
-- each connected board creates its own Active / Triage / Everything.
DELETE FROM `views`;
--> statement-breakpoint
DROP INDEX `views_tab`;--> statement-breakpoint
DROP INDEX `views_tab_name`;--> statement-breakpoint
CREATE UNIQUE INDEX `views_name` ON `views` (`name`);--> statement-breakpoint
ALTER TABLE `views` DROP COLUMN `tab`;--> statement-breakpoint
ALTER TABLE `views` DROP COLUMN `boards`;