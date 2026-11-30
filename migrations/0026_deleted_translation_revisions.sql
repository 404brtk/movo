CREATE TABLE `deleted_translation_revisions` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`revision` integer NOT NULL,
	PRIMARY KEY(`media_id`, `language`),
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
