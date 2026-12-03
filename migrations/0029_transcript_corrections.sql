CREATE TABLE `correction_passages` (
	`media_id` text NOT NULL,
	`key` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`media_id`, `key`),
	FOREIGN KEY (`media_id`) REFERENCES `transcript_corrections`(`media_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `transcript_corrections` (
	`media_id` text PRIMARY KEY NOT NULL,
	`attempt` text NOT NULL,
	`status` text NOT NULL,
	`connection_id` text,
	`model_id` text,
	`model_name` text,
	`context_tokens` integer,
	`source_revision` integer NOT NULL,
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
CREATE INDEX `correction_queue_order` ON `transcript_corrections` (`status`,`queued_at`);