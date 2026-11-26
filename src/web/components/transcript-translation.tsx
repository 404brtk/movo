import { useMemo, useRef, useState } from "react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { providerNames, type ModelChoice } from "../../shared/contracts/ask.ts";
import {
  TranslationLanguage,
  translationActive,
  translationLanguages,
  type TranslationRequest,
  type TranslationStatus,
} from "../../shared/contracts/translations.ts";
import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { detectedLanguage, languageName } from "../../shared/translation-languages.ts";
import {
  cancelTranslation,
  connectionsOptions,
  defaultModelOptions,
  enqueueTranslation,
  translationOptions,
  translationsOptions,
} from "../lib/api.ts";
import { AskConnect } from "./ask-connect.tsx";
import { ModelPicker } from "./ask-model-picker.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Progress, ProgressLabel } from "./ui/progress.tsx";

const languages = translationLanguages.toSorted((first, second) =>
  languageName(first).localeCompare(languageName(second), "en"),
);

function LanguageSelect({
  label,
  value,
  empty,
  available = languages,
  onChange,
}: {
  label: string;
  value: TranslationLanguage | null;
  empty?: string;
  available?: readonly TranslationLanguage[];
  onChange: (language: TranslationLanguage | null) => void;
}) {
  return (
    <label className="grid gap-1.5 font-medium">
      {label}
      <select
        className="h-9 w-full rounded-md border border-input bg-background px-2.5 font-normal text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        value={value ?? ""}
        onChange={(event) => {
          const next = event.currentTarget.value;
          onChange(Schema.is(TranslationLanguage)(next) ? next : null);
        }}
      >
        {empty ? <option value="">{empty}</option> : null}
        {available.map((language) => (
          <option key={language} value={language}>
            {languageName(language)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TranslationForm({
  revision,
  source,
  target,
  saved,
  pending,
  error,
  onSubmit,
}: {
  revision: number;
  source: TranslationLanguage | null;
  target: TranslationLanguage | null;
  saved: readonly TranslationLanguage[];
  pending: boolean;
  error: Error | null;
  onSubmit: (request: TranslationRequest) => void;
}) {
  const connections = useQuery(connectionsOptions);
  const defaults = useQuery(defaultModelOptions);
  const [sourceLanguage, setSourceLanguage] = useState(source);
  const [language, setLanguage] = useState(target);
  const [choice, setChoice] = useState<ModelChoice | null>(null);
  const [picking, setPicking] = useState(false);
  const model = choice ?? defaults.data ?? null;
  const connection = connections.data?.find(({ id }) => id === model?.connectionId);
  const available = languages.filter((code) => code !== sourceLanguage && !saved.includes(code));

  if (connections.isPending)
    return <output className="p-5 text-muted-foreground">Loading model connections…</output>;
  if (connections.isError)
    return (
      <div className="space-y-2 p-5">
        <p role="alert" className="text-destructive">
          {connections.error.message}
        </p>
        <Button variant="outline" onClick={() => void connections.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (!connections.data.length)
    return (
      <div className="p-5">
        <AskConnect purpose="translation" />
      </div>
    );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (model && connection && language && available.includes(language))
          onSubmit({ revision, language, sourceLanguage, model });
      }}
    >
      <div className="grid gap-3.5 px-5 pt-4">
        <LanguageSelect
          label="Translate to"
          value={language}
          available={available}
          empty="Choose a language"
          onChange={setLanguage}
        />
        <LanguageSelect
          label="Original language"
          value={sourceLanguage}
          empty="Auto"
          onChange={(next) => {
            setSourceLanguage(next);
            if (language === next) setLanguage(null);
          }}
        />
        <div className="grid gap-1.5">
          <span className="font-medium">Model</span>
          <ModelPicker
            field={{ label: "Translation model" }}
            local={connection?.reach === "this-computer"}
            requiresTools={false}
            value={connection ? model : null}
            onChoose={setChoice}
            open={picking}
            onOpenChange={setPicking}
          />
          {connection && connection.kind !== "server" ? (
            <p className="text-xs text-muted-foreground">
              Transcript text will be sent to {providerNames[connection.kind]}.
            </p>
          ) : connection?.reach === "network" ? (
            <p className="text-xs text-muted-foreground">
              Transcript text will be sent to {connection.baseUrl}.
            </p>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-destructive">
            {error.message}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button
          type="submit"
          disabled={pending || !language || !available.includes(language) || !connection}
        >
          {pending ? "Starting…" : "Translate"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function useTranscriptTranslation(
  mediaId: string,
  revision: number,
  transcript: Transcript,
) {
  const queryClient = useQueryClient();
  const listOptions = translationsOptions(mediaId);
  const list = useQuery(listOptions);
  const [language, setLanguage] = useState<TranslationLanguage | null>(null);
  const [draft, setDraft] = useState<{ target: TranslationLanguage | null } | null>(null);
  const [requested, setRequested] = useState<TranslationLanguage | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const source = detectedLanguage(transcript.language);
  const originalLabel = source ? `${languageName(source)} (original)` : "Original";
  const entries = list.data ?? [];
  const saved = entries.filter(({ resultRevision }) => resultRevision !== null);
  const current = saved.find((row) => row.language === language);
  const result = useQuery(translationOptions(mediaId, language, current?.resultRevision ?? null));
  const syncStatus = (next: TranslationStatus) => {
    queryClient.setQueryData(listOptions.queryKey, (rows = []) => [
      ...rows.filter((row) => row.language !== next.language),
      next,
    ]);
    return queryClient.invalidateQueries({ queryKey: listOptions.queryKey, exact: true });
  };
  const enqueue = useMutation({
    mutationFn: (request: TranslationRequest) => enqueueTranslation(mediaId, request),
    onSuccess: (next) => {
      setRequested(next.language);
      setDraft(null);
      return syncStatus(next);
    },
  });
  const cancel = useMutation({
    mutationFn: (target: TranslationLanguage) => cancelTranslation(mediaId, target),
    onSuccess: syncStatus,
  });
  const canTranslate = transcript.words.length > 0;
  const request = (target: TranslationLanguage | null) => {
    enqueue.reset();
    setDraft({ target });
  };
  const selected = result.data;
  const stale = selected !== undefined && selected.revision !== revision;
  const translation = useMemo(
    () => (selected && !stale ? { ...selected, speakers: transcript.speakers ?? [] } : selected),
    [selected, stale, transcript.speakers],
  );
  const active = entries.find(translationActive);
  const ready =
    requested !== null &&
    entries.some(
      (row) =>
        row.language === requested && row.status === "completed" && row.resultRevision !== null,
    );
  const failures = entries.filter(({ status }) => status === "failed" || status === "interrupted");
  const select = (next: TranslationLanguage | null) => {
    setLanguage(next);
    setRequested(null);
  };

  const control =
    canTranslate || saved.length > 0 ? (
      <>
        {saved.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button ref={trigger} variant="outline" size="sm" className="shrink-0" />}
              aria-label={`Transcript language: ${language ? languageName(language) : originalLabel}`}
            >
              {language ? languageName(language) : originalLabel}
              <HugeiconsIcon icon={ArrowDown01Icon} aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              <DropdownMenuRadioGroup
                value={language ?? "original"}
                onValueChange={(next) => select(Schema.is(TranslationLanguage)(next) ? next : null)}
              >
                <DropdownMenuRadioItem value="original">{originalLabel}</DropdownMenuRadioItem>
                {saved.map((row) => (
                  <DropdownMenuRadioItem key={row.language} value={row.language}>
                    {languageName(row.language)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {canTranslate ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    disabled={Boolean(active) || list.isError}
                    onClick={() => request(null)}
                  >
                    Translate to another language…
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button
            ref={trigger}
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={Boolean(active) || !list.isSuccess}
            onClick={() => request(null)}
          >
            Translate…
          </Button>
        )}
        <Dialog
          open={draft !== null}
          onOpenChange={(open) => {
            if (!open) setDraft(null);
          }}
        >
          <DialogContent finalFocus={trigger}>
            <DialogHeader>
              <DialogTitle>Translate transcript</DialogTitle>
              <DialogDescription>
                Save a version in another language for this recording.
              </DialogDescription>
            </DialogHeader>
            {draft ? (
              <TranslationForm
                revision={revision}
                source={source}
                target={draft.target}
                saved={saved
                  .filter((row) => row.resultRevision === revision)
                  .map((row) => row.language)}
                pending={enqueue.isPending}
                error={enqueue.error}
                onSubmit={(input) => enqueue.mutate(input)}
              />
            ) : null}
          </DialogContent>
        </Dialog>
      </>
    ) : null;

  const feedback = (
    <>
      {list.isError ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <p role="alert" className="text-destructive">
            {list.error.message}
          </p>
          <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {active ? (
        <div className="flex items-start gap-3 rounded-lg bg-subtle p-3">
          {active.status === "queued" ? (
            <output className="min-w-0 flex-1 text-xs font-medium">
              Waiting to translate to {languageName(active.language)}…
            </output>
          ) : (
            <Progress
              className="min-w-0 flex-1"
              value={active.total ? (100 * active.done) / active.total : null}
            >
              <ProgressLabel>Translating to {languageName(active.language)}…</ProgressLabel>
              {active.total ? (
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {active.done} of {active.total} passages
                </span>
              ) : null}
            </Progress>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={cancel.isPending}
            onClick={() => cancel.mutate(active.language)}
          >
            Stop
          </Button>
        </div>
      ) : null}
      {cancel.error ? (
        <p role="alert" className="text-xs text-destructive">
          {cancel.error.message}
        </p>
      ) : null}
      {ready && requested ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <output>{languageName(requested)} translation is ready.</output>
          <Button variant="ghost" size="sm" onClick={() => select(requested)}>
            View translation
          </Button>
        </div>
      ) : null}
      {failures.map((row) => (
        <div key={row.language} className="flex flex-wrap items-center gap-2 text-xs">
          <p role="alert" className="text-destructive">
            {languageName(row.language)}: {row.error}
          </p>
          {canTranslate ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={Boolean(active)}
              onClick={() => request(row.language)}
            >
              Try again
            </Button>
          ) : null}
        </div>
      ))}
      {stale && selected ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <p>This translation is based on an earlier version of the transcript.</p>
          {canTranslate ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={Boolean(active)}
              onClick={() => request(selected.language)}
            >
              Update translation
            </Button>
          ) : null}
        </div>
      ) : null}
      {language && result.isError ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <p role="alert" className="text-destructive">
            {result.error.message}
          </p>
          <Button variant="ghost" size="sm" onClick={() => void result.refetch()}>
            Try again
          </Button>
        </div>
      ) : null}
      {language && result.isFetching && !selected ? (
        <output className="text-xs text-muted-foreground">Loading translation…</output>
      ) : null}
    </>
  );
  return { language, translation, control, feedback };
}
