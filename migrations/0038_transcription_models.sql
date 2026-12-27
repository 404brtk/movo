ALTER TABLE `model_settings` ADD `transcription_model_id` text DEFAULT 'parakeet-ultra-q8' NOT NULL;--> statement-breakpoint
ALTER TABLE `transcription_jobs` ADD `result_model_id` text;--> statement-breakpoint
UPDATE `transcription_jobs` SET `result_model_id` = `model_id` WHERE `transcript` IS NOT NULL;--> statement-breakpoint
UPDATE `transcription_jobs` SET `speaker_model_id` = 'nemotron-3-diarization-q8' WHERE `speaker_model_id` = 'sortformer-4spk-q8' AND `status` = 'queued';--> statement-breakpoint
UPDATE `transcription_jobs` SET `speaker_model_id` = 'pyannote-campplus' WHERE `speaker_model_id` = 'pyannote-wespeaker' AND `status` = 'queued';--> statement-breakpoint
UPDATE `model_settings` SET `speaker_model_id` = 'nemotron-3-diarization-q8' WHERE `speaker_model_id` = 'sortformer-4spk-q8';--> statement-breakpoint
UPDATE `model_settings` SET `speaker_model_id` = 'pyannote-campplus' WHERE `speaker_model_id` = 'pyannote-wespeaker';
