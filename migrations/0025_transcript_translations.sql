CREATE TABLE `translation_chapters` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`chapter_id` text NOT NULL,
	`title` text NOT NULL,
	`source_title` text NOT NULL,
	PRIMARY KEY(`media_id`, `language`, `chapter_id`),
	FOREIGN KEY (`chapter_id`) REFERENCES `recording_chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`,`language`) REFERENCES `transcript_translations`(`media_id`,`language`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `translation_passages` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`key` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`media_id`, `language`, `key`),
	FOREIGN KEY (`media_id`,`language`) REFERENCES `transcript_translations`(`media_id`,`language`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `transcript_translations` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`source_language` text,
	`attempt` text NOT NULL,
	`connection_id` text,
	`model_id` text NOT NULL,
	`model_name` text NOT NULL,
	`context_tokens` integer,
	`scope` text NOT NULL,
	`fresh` integer NOT NULL,
	`status` text NOT NULL,
	`done` integer NOT NULL,
	`total` integer NOT NULL,
	`error` text,
	`queued_at` integer NOT NULL,
	`source_revision` integer NOT NULL,
	`transcript` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`result_revision` integer DEFAULT 0 NOT NULL,
	`result_source_revision` integer,
	`sources` text,
	`translated_at` integer,
	`translated_by` text,
	`summary` text,
	`key_points` text,
	`summary_source_at` integer,
	`summary_error` text,
	PRIMARY KEY(`media_id`, `language`),
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `ai_connections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `translation_queue_order` ON `transcript_translations` (`status`,`queued_at`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_transcript_changes` (
	`media_id` text NOT NULL,
	`version` text NOT NULL,
	`revision` integer NOT NULL,
	`kind` text NOT NULL,
	`source` text NOT NULL,
	`restored_revision` integer,
	`patch` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`media_id`, `version`, `revision`),
	FOREIGN KEY (`media_id`) REFERENCES `transcription_jobs`(`media_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_transcript_changes`("media_id", "version", "revision", "kind", "source", "restored_revision", "patch", "created_at") SELECT "media_id", 'original', "revision", "kind", "source", "restored_revision", "patch", "created_at" FROM `transcript_changes`;--> statement-breakpoint
DROP TABLE `transcript_changes`;--> statement-breakpoint
ALTER TABLE `__new_transcript_changes` RENAME TO `transcript_changes`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `search_passages` ADD `language` text;--> statement-breakpoint
DROP TABLE `media_search`;--> statement-breakpoint
DELETE FROM `search_passages`;--> statement-breakpoint
DELETE FROM `search_index`;--> statement-breakpoint
CREATE VIRTUAL TABLE `media_search` USING fts5(
	`media_id` UNINDEXED,
	`title`,
	`transcript`,
	`speakers`,
	`summary`,
	`translations`,
	tokenize = 'unicode61 remove_diacritics 2'
);
