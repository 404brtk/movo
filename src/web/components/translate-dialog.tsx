import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { providerNames, type ModelChoice } from "../../shared/contracts/ask.ts";
import {
  translationLanguages,
  type TranslationLanguage,
} from "../../shared/contracts/languages.ts";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select.tsx";

const languages = translationLanguages.toSorted((first, second) =>
  languageName(first).localeCompare(languageName(second), "en"),
);

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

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
  const { mediaId, originalLanguage, saved } = useRecordingLanguage();
  const client = useQueryClient();
  const job = useQuery(transcriptionOptions(mediaId)).data;
  const overview = useQuery(overviewOptions(mediaId)).data;
  const connections = useQuery(connectionsOptions);
  const defaults = useQuery(defaultModelOptions);
  const [chosenLanguage, setLanguage] = useState(request.language);
  const [choice, setChoice] = useState<ModelChoice | null>(null);
  const [picking, setPicking] = useState(false);
  const model = choice ?? defaults.data ?? null;
  const connection = connections.data?.find(({ id }) => id === model?.connectionId);
  const fixed = request.fresh ? request.language : null;
  const targets = languages.filter(
    (code) =>
      code !== originalLanguage &&
      (code === fixed || !saved.some((translation) => translation.language === code)),
  );
  const language = chosenLanguage && targets.includes(chosenLanguage) ? chosenLanguage : null;
  const start = useMutation({
    mutationFn: (picked: { language: TranslationLanguage; model: ModelChoice }) => {
      if (!job) throw new Error("The transcript is still loading.");
      return enqueueTranslation(mediaId, {
        sourceRevision: job.revision,
        language: picked.language,
        sourceLanguage: originalLanguage,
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
  const scope = scopeOf(
    passages,
    overview?.summary ? overview.summary.keyPoints.length : null,
    overview?.chapters.length ?? 0,
  );
  return (
    <form
      aria-label="Translate this recording"
      onSubmit={(event) => {
        event.preventDefault();
        if (language && model && connection && !start.isPending) start.mutate({ language, model });
      }}
    >
      <div className="grid gap-4 px-5 pt-3.5">
        {fixed === null ? (
          <div className="grid gap-1.5">
            <span id="translation-target" className="text-xs font-medium">
              Translate to
            </span>
            <Select
              items={Object.fromEntries(targets.map((code) => [code, languageName(code)]))}
              value={language}
              onValueChange={setLanguage}
            >
              <SelectTrigger aria-labelledby="translation-target">
                <SelectValue placeholder="Choose a language" />
              </SelectTrigger>
              <SelectContent>
                {targets.map((code) => (
                  <SelectItem key={code} value={code}>
                    {languageName(code)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <span className="text-xs font-medium">Model</span>
          <ModelPicker
            field={{ label: "Translation model", wide: true }}
            local={connection?.reach === "this-computer"}
            requiresTools={false}
            value={connection ? model : null}
            onChoose={setChoice}
            open={picking}
            onOpenChange={setPicking}
          />
          <p className="text-xs/[18px] text-pretty text-muted-foreground">
            {destination ? "Sends" : "Translates"} {scope}
            {destination ? ` to ${destination}` : " on this computer"}.
          </p>
        </div>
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
          {again ? (
            <DialogDescription>
              Your fixes in {nameOf(again)} are replaced. The current version stays readable until
              the new one is ready.
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {translating ? <TranslateForm request={translating} onDone={closeTranslate} /> : null}
      </DialogContent>
    </Dialog>
  );
}
