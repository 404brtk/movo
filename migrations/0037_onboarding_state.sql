CREATE TABLE `onboarding_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`completed` integer DEFAULT false NOT NULL,
	CONSTRAINT "onboarding_state_single_row" CHECK("onboarding_state"."id" = 1)
);
--> statement-breakpoint
INSERT INTO `onboarding_state` (`id`, `completed`)
SELECT 1, 1
WHERE EXISTS (SELECT 1 FROM `media_items`)
   OR EXISTS (SELECT 1 FROM `download_jobs`)
   OR EXISTS (SELECT 1 FROM `ai_connections`)
   OR EXISTS (SELECT 1 FROM `chats`)
   OR EXISTS (SELECT 1 FROM `tags`)
   OR EXISTS (SELECT 1 FROM `dictionary_entries`)
   OR EXISTS (
     SELECT 1
     FROM `model_settings`
     WHERE `correct_with_ai` = 1 OR `search_by_meaning` = 1
   );
