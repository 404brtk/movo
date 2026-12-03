PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_correction_passages` (
	`media_id` text NOT NULL,
	`key` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`media_id`, `key`),
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_correction_passages`("media_id", "key", "text") SELECT "media_id", "key", "text" FROM `correction_passages`;--> statement-breakpoint
DROP TABLE `correction_passages`;--> statement-breakpoint
ALTER TABLE `__new_correction_passages` RENAME TO `correction_passages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__new_transcript_corrections` (
	`attempt` text PRIMARY KEY NOT NULL,
	`media_id` text NOT NULL,
	`status` text NOT NULL,
	`connection_id` text,
	`model_id` text,
	`model_name` text,
	`context_tokens` integer,
	`done` integer NOT NULL,
	`total` integer NOT NULL,
	`error` text,
	`queued_at` integer NOT NULL,
	`result_revision` integer,
	`corrected_count` integer,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `ai_connections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_transcript_corrections`("attempt", "media_id", "status", "connection_id", "model_id", "model_name", "context_tokens", "done", "total", "error", "queued_at", "result_revision", "corrected_count") SELECT "attempt", "media_id", "status", "connection_id", "model_id", "model_name", "context_tokens", "done", "total", "error", "queued_at", "result_revision", "corrected_count" FROM `transcript_corrections`;--> statement-breakpoint
DROP TABLE `transcript_corrections`;--> statement-breakpoint
ALTER TABLE `__new_transcript_corrections` RENAME TO `transcript_corrections`;--> statement-breakpoint
CREATE INDEX `correction_queue_order` ON `transcript_corrections` (`status`,`queued_at`);--> statement-breakpoint
CREATE INDEX `correction_attempts` ON `transcript_corrections` (`media_id`,`queued_at`);