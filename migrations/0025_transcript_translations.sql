CREATE TABLE `transcript_translations` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`source_language` text,
	`revision` integer NOT NULL,
	`attempt` text NOT NULL,
	`connection_id` text,
	`model_id` text NOT NULL,
	`context_tokens` integer,
	`status` text NOT NULL,
	`done` integer NOT NULL,
	`total` integer NOT NULL,
	`error` text,
	`result_revision` integer,
	`result` text,
	`queued_at` integer NOT NULL,
	PRIMARY KEY(`media_id`, `language`),
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`connection_id`) REFERENCES `ai_connections`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `translation_queue_order` ON `transcript_translations` (`status`,`queued_at`);