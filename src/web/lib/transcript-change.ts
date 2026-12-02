import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, mediaListKey, translationsOptions } from "./api.ts";
import { originalVersion, type TranscriptVersion } from "./transcript-version.ts";

export function useTranscriptChange<Request, Result>(
  version: Pick<TranscriptVersion, "mediaId" | "queryKey">,
  change: (request: Request) => Promise<Result>,
  outcome: {
    onSuccess?: (result: Result, request: Request) => void;
    onError?: (error: Error, request: Request) => void;
  } = {},
) {
  const client = useQueryClient();
  const { queryKey } = version;
  return useMutation({
    mutationFn: change,
    onMutate: () => client.cancelQueries({ queryKey, exact: true }),
    onSuccess: async (result, request) => {
      client.setQueryData(queryKey, result);
      outcome.onSuccess?.(result, request);
      void client.invalidateQueries({
        queryKey: translationsOptions(version.mediaId).queryKey,
        exact: true,
      });
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: mediaListKey }),
      ]);
    },
    onError: async (error, request) => {
      outcome.onError?.(error, request);
      if (error instanceof ApiError && error.status === 409)
        await client.invalidateQueries({ queryKey });
    },
  });
}

export function useUndoChange(mediaId: string, onSuccess?: () => void) {
  const version = originalVersion(mediaId);
  return useTranscriptChange(
    version,
    (request: { revision: number; target: number }) => version.restore(request),
    onSuccess ? { onSuccess } : {},
  );
}
