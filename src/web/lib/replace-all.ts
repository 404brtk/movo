import { useTranslation } from "react-i18next";
import type { TranscriptReplace } from "../../shared/contracts/transcriptions.ts";
import { toastManager } from "./toasts.ts";
import { useTranscriptChange } from "./transcript-change.ts";
import type { TranscriptVersion, VersionContent } from "./transcript-version.ts";

interface Replacement {
  request: TranscriptReplace;
  notice: { title: string; description?: string };
}

export function useReplaceAll(version: TranscriptVersion) {
  const { t } = useTranslation("transcript");
  const undo = useTranscriptChange(
    version,
    ({ revision }: VersionContent) => version.undo({ revision, change: revision }),
    {
      onError: (error) =>
        toastManager.add({
          title: t("undoError"),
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
          title: t("replaceError"),
          description: error.message,
          priority: "high",
        }),
      onSuccess: (replaced, { notice }) => {
        let undoStarted = false;
        const toastId = toastManager.add({
          ...notice,
          actionProps: {
            children: t("undo"),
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
