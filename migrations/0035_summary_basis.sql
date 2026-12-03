ALTER TABLE `recording_overviews` DROP COLUMN `summary_revision`;--> statement-breakpoint
ALTER TABLE `recording_overviews` ADD `summary_basis` text;
