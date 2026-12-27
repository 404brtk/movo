ALTER TABLE `model_settings` ADD `transcription_model_id` text DEFAULT 'parakeet-ultra-q8' NOT NULL;--> statement-breakpoint
ALTER TABLE `transcription_jobs` ADD `result_model_id` text;--> statement-breakpoint
UPDATE `transcription_jobs` SET `result_model_id` = `model_id` WHERE `transcript` IS NOT NULL;--> statement-breakpoint
UPDATE `transcription_jobs` SET `speaker_model_id` = NULL, `speaker_device` = NULL, `result_speaker_model_id` = NULL, `result_speaker_device` = NULL;--> statement-breakpoint
UPDATE `model_settings` SET `speaker_model_id` = NULL;