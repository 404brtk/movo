import { useCallback, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { RecordingOverview } from "../../shared/contracts/overview.ts";
import { mediaListKey, overviewOptions, translationsOptions } from "./api.ts";

const expandedKey = "movo.summary.expanded";

type OverviewResult = RecordingOverview | { overview: RecordingOverview };

const overviewOf = (result: OverviewResult) => ("overview" in result ? result.overview : result);

export function useOverviewChange<Input, Output extends OverviewResult>(
  mediaId: string,
  change: (input: Input) => Promise<Output>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: async (result) => {
      queryClient.setQueryData(overviewOptions(mediaId).queryKey, overviewOf(result));
      void queryClient.invalidateQueries({ queryKey: translationsOptions(mediaId).queryKey });
      await queryClient.invalidateQueries({ queryKey: mediaListKey });
    },
  });
}

function readStoredExpanded() {
  try {
    return localStorage.getItem(expandedKey) === "true";
  } catch {
    return false;
  }
}

export function useSummaryExpanded() {
  const [expanded, setExpandedState] = useState(readStoredExpanded);
  const setExpanded = useCallback((next: boolean) => {
    setExpandedState(next);
    try {
      localStorage.setItem(expandedKey, String(next));
    } catch {
      return;
    }
  }, []);
  return [expanded, setExpanded] as const;
}
