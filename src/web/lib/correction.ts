import { useEffect, useState } from "react";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { correctionActive, type CorrectionStatus } from "../../shared/contracts/corrections.ts";
import {
  cancelCorrection,
  correctionAttemptOptions,
  correctionOptions,
  mediaListKey,
  resumeCorrection,
  startCorrection,
  transcriptionOptions,
} from "./api.ts";

const passageWord = (total: number) => (total === 1 ? "passage" : "passages");

export const passageProgress = (done: number, total: number) =>
  done === 0
    ? `Checking ${total.toLocaleString("en-US")} ${passageWord(total)}`
    : `${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${passageWord(total)} checked`;

const correctionKey = (mediaId: string) => ["correction", mediaId];
export const startingCorrection = (mediaId: string) => ["start-correction", mediaId];

function useSettle(mediaId: string) {
  const client = useQueryClient();
  return (status: CorrectionStatus | null) => {
    client.setQueriesData({ queryKey: correctionKey(mediaId) }, status);
    void client.invalidateQueries({ queryKey: correctionKey(mediaId) });
  };
}

export function useStartCorrection(mediaId: string) {
  return useMutation({
    mutationKey: startingCorrection(mediaId),
    mutationFn: () => startCorrection(mediaId),
    onSuccess: useSettle(mediaId),
  });
}

function useRefreshWhenFinished(mediaId: string, status: CorrectionStatus | null) {
  const client = useQueryClient();
  const shownRevision = useQuery(transcriptionOptions(mediaId)).data?.revision;
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(() => new Set());
  if (status && correctionActive(status) && !seenActive.has(status.attempt))
    setSeenActive(new Set([...seenActive, status.attempt]));
  const justFinished =
    status !== null && !correctionActive(status) && seenActive.has(status.attempt);
  const savedAfterShown =
    status?.resultRevision != null &&
    shownRevision !== undefined &&
    status.resultRevision > shownRevision;
  const finished =
    status !== null && (justFinished || savedAfterShown)
      ? `${status.attempt}:${status.status}`
      : null;
  useEffect(() => {
    if (finished === null) return;
    void client.invalidateQueries({ queryKey: transcriptionOptions(mediaId).queryKey });
    void client.invalidateQueries({ queryKey: mediaListKey });
  }, [client, finished, mediaId]);
  return justFinished;
}

export function useCorrectionAttempt(mediaId: string, attempt: string | null) {
  const correction = useQuery({
    ...correctionAttemptOptions(mediaId, attempt ?? ""),
    enabled: attempt !== null,
  });
  useRefreshWhenFinished(mediaId, correction.data ?? null);
  return correction;
}

export function useCorrection(mediaId: string, revision: number | undefined) {
  const correction = useQuery(correctionOptions(mediaId, revision));
  const status = correction.data ?? null;
  const justFinished = useRefreshWhenFinished(mediaId, status);
  const settle = useSettle(mediaId);
  const startError = useMutationState({
    filters: { mutationKey: startingCorrection(mediaId) },
    select: (mutation) => mutation.state.error,
  }).at(-1);
  return {
    status,
    justFinished,
    startError: startError ?? null,
    resume: useMutation({
      mutationKey: startingCorrection(mediaId),
      mutationFn: (attempt: string) => resumeCorrection(mediaId, attempt),
      onSuccess: settle,
    }),
    stop: useMutation({
      mutationFn: (attempt: string) => cancelCorrection(mediaId, attempt),
      onSuccess: settle,
    }),
  };
}
