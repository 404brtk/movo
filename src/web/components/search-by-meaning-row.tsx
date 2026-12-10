import { useId, type ReactNode } from "react";
import { AiSearchIcon } from "@hugeicons/core-free-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ModelStatus } from "../../shared/contracts/models.ts";
import type { SearchByMeaningStatus } from "../../shared/contracts/search-by-meaning.ts";
import {
  chooseSearchByMeaning,
  mediaListKey,
  modelsOptions,
  searchByMeaningOptions,
} from "../lib/api.ts";
import { formatBytes } from "../lib/format.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { ModelActions, ModelDetails, useModelInstallation } from "./model-row.tsx";
import { Button } from "./ui/button.tsx";
import { Collapsible } from "./ui/collapsible.tsx";
import { Progress } from "./ui/progress.tsx";
import { Switch } from "./ui/switch.tsx";

const transcripts = (count: number) => `${count} ${count === 1 ? "transcript" : "transcripts"}`;

function IndexProgress({
  status,
  onRetry,
  retrying,
}: {
  status: SearchByMeaningStatus;
  onRetry: () => void;
  retrying: boolean;
}): ReactNode {
  if (status.error)
    return (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span role="alert" className="wrap-anywhere text-destructive">
          {status.error}
        </span>
        <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
          Try again
        </Button>
      </span>
    );
  if (status.total === 0) return "Transcripts become searchable by meaning as you add them.";
  if (status.indexed === status.total)
    return status.total === 1
      ? "The transcript can be searched by meaning."
      : `All ${transcripts(status.total)} can be searched by meaning.`;
  return (
    <>
      <Progress
        aria-label="Preparing transcripts for search by meaning"
        value={status.indexed}
        max={status.total}
        className="mt-1 mb-1.5 block"
      />
      <p className="tabular-nums">
        Preparing {status.indexed} of {transcripts(status.total)}. Search already finds the ready
        ones.
      </p>
    </>
  );
}

export function SearchByMeaningRow({ model }: { model: ModelStatus }) {
  const switchId = useId();
  const descriptionId = useId();
  const queryClient = useQueryClient();
  const status = useQuery(searchByMeaningOptions);
  const installation = useModelInstallation(model);
  const choice = useMutation({
    mutationFn: chooseSearchByMeaning,
    onSuccess: (updated) => {
      queryClient.setQueryData(searchByMeaningOptions.queryKey, updated);
      void queryClient.invalidateQueries({ queryKey: modelsOptions.queryKey });
      void queryClient.invalidateQueries({ queryKey: mediaListKey });
    },
  });
  const enabled = choice.isPending ? choice.variables.enabled : status.data?.enabled;
  const ready = model.state === "ready" && !installation.busy;
  const note =
    enabled && status.data ? (
      ready ? (
        <IndexProgress
          status={status.data}
          retrying={choice.isPending}
          onRetry={() => choice.mutate({ enabled: true })}
        />
      ) : installation.busy ? (
        "Search by meaning starts once the download is verified. You can keep using Movo."
      ) : null
    ) : null;
  return (
    <li className="py-3">
      <Collapsible>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <span className="w-[30px] shrink-0 self-start pt-px">
            <AccentIcon icon={AiSearchIcon} size={20} />
          </span>
          <div className="min-w-[200px] flex-1">
            <label htmlFor={switchId} className="block text-[13.5px]/[normal] font-medium">
              Search by meaning
            </label>
            <p
              id={descriptionId}
              className="mt-px text-xs/[18px] text-pretty text-muted-foreground tabular-nums"
            >
              Also finds passages that say the same thing in other words or another language. Uses{" "}
              {model.name} · {formatBytes(model.bytes)}. Gemma is provided under and subject to the{" "}
              <a
                href="https://ai.google.dev/gemma/terms"
                target="_blank"
                rel="noreferrer"
                className="rounded-sm font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Gemma Terms of Use
              </a>
              .
            </p>
          </div>
          {enabled ? (
            <ModelActions
              model={model}
              title="Search by meaning"
              installation={installation}
              downloadLabel="Download model"
              subject={model.name}
            />
          ) : null}
          <Switch
            id={switchId}
            checked={enabled ?? false}
            disabled={choice.isPending || !status.data}
            aria-describedby={descriptionId}
            onCheckedChange={(checked) => choice.mutate({ enabled: checked })}
          />
        </div>
        <ModelDetails
          model={model}
          title="Search by meaning"
          installation={installation}
          note={note}
          className="pl-11"
        />
        {status.error || choice.error ? (
          <p role="alert" className="mt-2 pl-11 text-xs/[18px] wrap-anywhere text-destructive">
            {(choice.error ?? status.error)?.message}
          </p>
        ) : null}
      </Collapsible>
    </li>
  );
}
