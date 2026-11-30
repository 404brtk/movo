import { useState } from "react";
import { InformationCircleIcon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { providerNames, type ModelChoice } from "../../shared/contracts/ask.ts";
import { TranslationLanguage, translationLanguages } from "../../shared/contracts/languages.ts";
import type { TranslationStatus } from "../../shared/contracts/translations.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { languageName } from "../../shared/translation-languages.ts";
import {
  connectionsOptions,
  defaultModelOptions,
  enqueueTranslation,
  overviewOptions,
  transcriptionOptions,
  translationsOptions,
} from "../lib/api.ts";
import { AskConnect } from "./ask-connect.tsx";
import { ModelPicker } from "./ask-model-picker.tsx";
import { useRecordingLanguage, type TranslateRequest } from "./recording-language.tsx";
import { Spinner } from "./spinner.tsx";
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

const languages = translationLanguages.toSorted((first, second) =>
  languageName(first).localeCompare(languageName(second), "en"),
);

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

function LanguageField({
  id,
  label,
  value,
  choices,
  describe,
  empty,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: TranslationLanguage | null;
  choices: readonly TranslationLanguage[];
  describe: (language: TranslationLanguage) => string;
  empty: string;
  disabled?: boolean;
  onChange: (language: TranslationLanguage | null) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const next = event.currentTarget.value;
            onChange(Schema.is(TranslationLanguage)(next) ? next : null);
          }}
          className="h-8 w-full appearance-none rounded-md border border-input bg-background pr-8 pl-2.5 text-base shadow-field transition-[border-color,box-shadow] outline-none focus-visible:border-ring focus-visible:shadow-none focus-visible:ring-3 focus-visible:ring-ring/20 disabled:opacity-45 md:text-[13px] dark:bg-input/30"
        >
          <option value="">{empty}</option>
          {choices.map((language) => (
            <option key={language} value={language}>
              {describe(language)}
            </option>
          ))}
        </select>
        <HugeiconsIcon
          icon={UnfoldMoreIcon}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
      </div>
    </div>
  );
}

function scopeOf(passages: number, keyPoints: number | null, chapters: number) {
  const parts = [plural(passages, "passage")];
  if (keyPoints !== null)
    parts.push(
      keyPoints > 0 ? `the summary with ${plural(keyPoints, "key point")}` : "the summary",
    );
  if (chapters > 0) parts.push(plural(chapters, "chapter title"));
  return parts.length === 1
    ? parts[0]
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

function TranslateForm({ request, onDone }: { request: TranslateRequest; onDone: () => void }) {
  const { mediaId, originalLanguage, saved, nameOf } = useRecordingLanguage();
  const client = useQueryClient();
  const job = useQuery(transcriptionOptions(mediaId)).data;
  const overview = useQuery(overviewOptions(mediaId)).data;
  const connections = useQuery(connectionsOptions);
  const defaults = useQuery(defaultModelOptions);
  const [sourceLanguage, setSourceLanguage] = useState(originalLanguage);
  const [chosenLanguage, setLanguage] = useState(request.language);
  const [choice, setChoice] = useState<ModelChoice | null>(null);
  const [picking, setPicking] = useState(false);
  const model = choice ?? defaults.data ?? null;
  const connection = connections.data?.find(({ id }) => id === model?.connectionId);
  const fixed = request.fresh ? request.language : null;
  const targets = languages.filter(
    (code) =>
      code !== sourceLanguage &&
      (code === fixed || !saved.some((translation) => translation.language === code)),
  );
  const language = chosenLanguage && targets.includes(chosenLanguage) ? chosenLanguage : null;
  const start = useMutation({
    mutationFn: (picked: { language: TranslationLanguage; model: ModelChoice }) => {
      if (!job) throw new Error("The transcript is still loading.");
      return enqueueTranslation(mediaId, {
        sourceRevision: job.revision,
        language: picked.language,
        sourceLanguage,
        model: picked.model,
        fresh: request.fresh,
      });
    },
    onSuccess: (status: TranslationStatus) => {
      client.setQueryData(translationsOptions(mediaId).queryKey, (list = []) => [
        ...list.filter((entry) => entry.language !== status.language),
        status,
      ]);
      void client.invalidateQueries({
        queryKey: translationsOptions(mediaId).queryKey,
        exact: true,
      });
      onDone();
    },
  });

  if (connections.isPending || defaults.isPending)
    return (
      <output className="flex items-center gap-2 px-5 pt-4 pb-5 text-muted-foreground">
        <Spinner />
        Loading models…
      </output>
    );
  if (connections.isError)
    return (
      <div className="space-y-3 px-5 pt-4 pb-5">
        <p role="alert" className="wrap-anywhere text-destructive">
          {connections.error.message}
        </p>
        <Button variant="outline" size="sm" onClick={() => void connections.refetch()}>
          Try again
        </Button>
      </div>
    );
  if (connections.data.length === 0)
    return (
      <div className="px-5 pt-4 pb-5">
        <AskConnect purpose="translation" />
      </div>
    );

  const passages = job?.transcript ? transcriptPassages(job.transcript.words).length : 0;
  const destination =
    connection?.kind === "server"
      ? connection.reach === "this-computer"
        ? null
        : connection.baseUrl
      : connection
        ? providerNames[connection.kind]
        : null;
  return (
    <form
      aria-label="Translate this recording"
      onSubmit={(event) => {
        event.preventDefault();
        if (language && model && connection && !start.isPending) start.mutate({ language, model });
      }}
    >
      <div className="grid gap-3.5 px-5 pt-3.5">
        <LanguageField
          id="translation-target"
          label="Translate to"
          value={language}
          choices={targets}
          describe={languageName}
          empty="Choose a language"
          disabled={fixed !== null}
          onChange={setLanguage}
        />
        <LanguageField
          id="translation-source"
          label="Original language"
          value={sourceLanguage}
          choices={languages}
          describe={(code) =>
            code === originalLanguage ? `${languageName(code)} · detected` : languageName(code)
          }
          empty="Detect from the text"
          onChange={setSourceLanguage}
        />
        <div className="grid gap-1.5">
          <span className="text-xs font-medium">Model</span>
          <ModelPicker
            field={{ label: "Translation model" }}
            local={connection?.reach === "this-computer"}
            requiresTools={false}
            value={connection ? model : null}
            onChoose={setChoice}
            open={picking}
            onOpenChange={setPicking}
          />
          {destination ? (
            <p className="flex gap-1.5 text-xs text-muted-foreground">
              <HugeiconsIcon
                icon={InformationCircleIcon}
                aria-hidden="true"
                className="mt-px size-3.5 shrink-0"
              />
              The transcript, summary and chapters will be sent to {destination}.
            </p>
          ) : null}
        </div>
        <p className="rounded-[10px] bg-subtle px-3 py-2.5 text-[13px]/5 text-muted-foreground">
          <span className="font-medium text-foreground">Includes</span>{" "}
          {scopeOf(
            passages,
            overview?.summary ? overview.summary.keyPoints.length : null,
            overview?.chapters.length ?? 0,
          )}
          . You can keep reading {nameOf(null)} while it runs.
        </p>
        {start.isError ? (
          <p role="alert" className="text-xs wrap-anywhere text-destructive">
            {start.error.message}
          </p>
        ) : null}
      </div>
      <DialogFooter>
        <DialogClose render={<Button variant="ghost" />} disabled={start.isPending}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          aria-busy={start.isPending}
          disabled={start.isPending || !language || !connection || !job}
        >
          {start.isPending ? <Spinner /> : null}
          {start.isPending ? "Starting…" : "Translate"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TranslateDialog() {
  const { translating, closeTranslate, nameOf } = useRecordingLanguage();
  const again = translating?.fresh && translating.language;
  return (
    <Dialog
      open={translating !== null}
      onOpenChange={(open) => {
        if (!open) closeTranslate();
      }}
    >
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle>
            {again ? `Translate ${nameOf(again)} again` : "Translate this recording"}
          </DialogTitle>
          <DialogDescription>
            {again
              ? `Movo writes the ${nameOf(again)} version again from the original. Your fixes in ${nameOf(again)} are replaced, and the current version stays readable until the new one is ready.`
              : "Movo saves a second version of this recording in the language you choose. The original stays as it is."}
          </DialogDescription>
        </DialogHeader>
        {translating ? <TranslateForm request={translating} onDone={closeTranslate} /> : null}
      </DialogContent>
    </Dialog>
  );
}
