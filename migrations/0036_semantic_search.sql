CREATE TABLE `semantic_sources` (
	`id` integer PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`language` text,
	`revision` integer NOT NULL,
	`title` text NOT NULL,
	`recipe` text NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`,`language`) REFERENCES `transcript_translations`(`media_id`,`language`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `semantic_sources_media` ON `semantic_sources` (`media_id`,`language`);--> statement-breakpoint
CREATE TABLE `semantic_windows` (
	`id` integer PRIMARY KEY NOT NULL,
	`source_id` integer NOT NULL,
	`start_ms` integer NOT NULL,
	`text` text NOT NULL,
	`vector` blob NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `semantic_sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `semantic_windows_source` ON `semantic_windows` (`source_id`);--> statement-breakpoint
ALTER TABLE `model_settings` ADD `search_by_meaning` integer DEFAULT false NOT NULL;