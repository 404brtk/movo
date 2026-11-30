import type { TranscriptReplace } from "../../shared/contracts/transcriptions.ts";
import { toastManager } from "./toasts.ts";
import { useTranscriptChange } from "./transcript-change.ts";
import type { TranscriptVersion, VersionContent } from "./transcript-version.ts";

interface Replacement {
  request: TranscriptReplace;
  notice: { title: string; description?: string };
}

async function undoReplacement(version: TranscriptVersion, replaced: VersionContent) {
  const { changes } = await version.readChanges({ limit: 2, offset: 0 });
  return version.restore({
    revision: replaced.revision,
    target: changes[1]?.revision ?? replaced.resultRevision,
  });
}

export function useReplaceAll(version: TranscriptVersion) {
  const undo = useTranscriptChange(
    version,
    (replaced: VersionContent) => undoReplacement(version, replaced),
    {
      onError: (error) =>
        toastManager.add({
          title: "Could not undo the replacement",
          description: error.message,
          priority: "high",
        }),
    },
  );
  const replace = useTranscriptChange(
    version,
    ({ request }: Replacement) => version.replace(request),
    {
      onError: (error) =>
        toastManager.add({
          title: "Could not replace matches",
          description: error.message,
          priority: "high",
        }),
      onSuccess: (replaced, { notice }) => {
        let undoStarted = false;
        const toastId = toastManager.add({
          ...notice,
          actionProps: {
            children: "Undo",
            onClick: () => {
              if (undoStarted) return;
              undoStarted = true;
              toastManager.close(toastId);
              undo.mutate(replaced);
            },
          },
        });
      },
    },
  );
  return {
    pending: replace.isPending,
    replaceAll: (replacement: Replacement) => replace.mutate(replacement),
  };
}

export type ReplaceAll = ReturnType<typeof useReplaceAll>;
