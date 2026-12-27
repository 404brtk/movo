import i18n from "../i18n.ts";
import { useTranslation } from "react-i18next";
import { Schema } from "effect";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RetiredSpeakerModelId,
  retiredSpeakerModelNames,
  type ModelId,
} from "../../shared/contracts/models.ts";
import type {
  TranscriptChange,
  TranscriptionDevice,
  TranscriptionJob,
  TranscriptionRetry,
} from "../../shared/contracts/transcriptions.ts";
import {
  cancelTranscription,
  enqueueTranscription,
  mediaListKey,
  modelsOptions,
  retryTranscription,
  transcriptionOptions,
} from "./api.ts";
import { formatDevice } from "./format.ts";
import { originalVersion, versionHistoryOptions } from "./transcript-version.ts";

export const isActiveTranscription = (job: TranscriptionJob | null | undefined) =>
  job?.status === "queued" || job?.status === "running";

export type TranscriptionAction = "start" | "cancel" | "retry" | TranscriptionRetry;

export function useTranscriptionAction(mediaId: string) {
  const queryClient = useQueryClient();
  const { queryKey } = transcriptionOptions(mediaId);
  return useMutation({
    mutationKey: ["transcription-action", mediaId],
    mutationFn: (action: TranscriptionAction) =>
      action === "start"
        ? enqueueTranscription(mediaId)
        : action === "cancel"
          ? cancelTranscription(mediaId)
          : retryTranscription(mediaId, action === "retry" ? undefined : action),
    onMutate: () => queryClient.cancelQueries({ queryKey, exact: true }),
    onSuccess: (job) => {
      queryClient.setQueryData(queryKey, job);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey, exact: true }),
        queryClient.invalidateQueries({ queryKey: mediaListKey }),
      ]),
  });
}

export type TranscriptionActionMutation = ReturnType<typeof useTranscriptionAction>;

export const hasEdits = (job: TranscriptionJob) => job.revision > job.resultRevision;

export function editNote(changes: readonly TranscriptChange[], complete: boolean) {
  const kinds = new Set(changes.map((change) => change.kind));
  if (kinds.has("restore") || !kinds.has("correction")) return i18n.t("transcript:editedNote");
  return complete && kinds.size === 1
    ? i18n.t("transcript:correctedNote")
    : i18n.t("transcript:editedCorrectedNote");
}

export function useEditNote(job: TranscriptionJob) {
  const edited = hasEdits(job);
  const history = useInfiniteQuery({
    ...versionHistoryOptions(originalVersion(job.mediaId), job.revision),
    enabled: edited,
  });
  if (!edited) return null;
  const changes = history.data?.pages.flatMap((page) => page.changes) ?? [];
  return editNote(changes, !history.hasNextPage);
}

function useModelNames() {
  const models = useQuery(modelsOptions);
  return (modelId: ModelId | RetiredSpeakerModelId) =>
    Schema.is(RetiredSpeakerModelId)(modelId)
      ? retiredSpeakerModelNames[modelId]
      : (models.data?.models.find((model) => model.id === modelId)?.name ?? modelId);
}

export function useResultDescription() {
  const { t } = useTranslation("transcript");
  const modelName = useModelNames();
  return (job: TranscriptionJob, { devices = false } = {}) => {
    const onDevice = (device: TranscriptionDevice | null) =>
      devices && device ? t("device", { device: formatDevice(device) }) : "";
    const transcribed = t("transcribedBy", {
      model: modelName(job.resultModelId ?? job.modelId),
      device: onDevice(job.resultDevice),
    });
    const speakers = job.resultSpeakerModelId;
    return speakers
      ? t("speakersBy", {
          transcribed,
          model: modelName(speakers),
          device: onDevice(job.resultSpeakerDevice),
        })
      : transcribed;
  };
}
