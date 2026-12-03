ALTER TABLE `recording_overviews` ADD `summary_basis` text;--> statement-breakpoint
UPDATE `recording_overviews` SET `summary_basis` = (
	SELECT json_object(
		'texts', json((SELECT json_group_array(json_extract(word.value, '$.text') ORDER BY word.key) FROM json_each(job.transcript, '$.words') AS word)),
		'speakers', json((SELECT json_group_array(json_extract(word.value, '$.speaker') ORDER BY word.key) FROM json_each(job.transcript, '$.words') AS word)),
		'names', json(coalesce(json_extract(job.transcript, '$.speakers'), '[]'))
	)
	FROM `transcription_jobs` AS job
	WHERE job.media_id = `recording_overviews`.`media_id`
		AND job.revision = `recording_overviews`.`summary_revision`
		AND job.result_revision = `recording_overviews`.`summary_result_revision`
		AND job.updated_at <= `recording_overviews`.`summary_updated_at`
		AND job.transcript IS NOT NULL
)
WHERE `summary` IS NOT NULL AND `summary_revision` IS NOT NULL;--> statement-breakpoint
ALTER TABLE `recording_overviews` DROP COLUMN `summary_revision`;
