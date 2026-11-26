CREATE TABLE `translation_passages` (
	`media_id` text NOT NULL,
	`language` text NOT NULL,
	`key` text NOT NULL,
	`text` text NOT NULL,
	PRIMARY KEY(`media_id`, `language`, `key`),
	FOREIGN KEY (`media_id`,`language`) REFERENCES `transcript_translations`(`media_id`,`language`) ON UPDATE no action ON DELETE cascade
);
