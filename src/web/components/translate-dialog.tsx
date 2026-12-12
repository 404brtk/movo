import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { providerNames, type ModelChoice } from "../../shared/contracts/ask.ts";
import {
  translationLanguages,
  type TranslationLanguage,
} from "../../shared/contracts/languages.ts";
import type { TranslationStatus } from "../../shared/contracts/translations.ts";
import { transcriptPassages } from "../../shared/transcript-passages.ts";
import { languageName } from "../lib/language-name.ts";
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

function TranslateForm({ request, onDone }: { request: TranslateRequest; onDone: () => void }) {
  const { t, i18n } = useTranslation("recording");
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
  const languages = translationLanguages.toSorted((first, second) =>
    languageName(first).localeCompare(languageName(second), i18n.resolvedLanguage),
  );
  const targets = languages.filter(
    (code) =>
      code !== originalLanguage &&
      (code === fixed || !saved.some((translation) => translation.language === code)),
  );
  const language = chosenLanguage && targets.includes(chosenLanguage) ? chosenLanguage : null;
  const start = useMutation({
    mutationFn: (picked: { language: TranslationLanguage; model: ModelChoice }) => {
      if (!job) throw new Error(t("stillLoading"));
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
        {t("loadingModels")}
      </output>
    );
  if (connections.isError)
    return (
      <div className="space-y-3 px-5 pt-4 pb-5">
        <p role="alert" className="wrap-anywhere text-destructive">
          {connections.error.message}
        </p>
        <Button variant="outline" size="sm" onClick={() => void connections.refetch()}>
          {t("retry")}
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
  const points = overview?.summary?.keyPoints.length;
  const chapters = overview?.chapters.length ?? 0;
  const scope = new Intl.ListFormat(i18n.resolvedLanguage, {
    type: "conjunction",
  }).format(
    [
      t("passages", { count: passages }),
      points === undefined
        ? null
        : points
          ? t("summaryWithPoints", { count: points })
          : t("theSummary"),
      chapters ? t("chapterTitles", { count: chapters }) : null,
    ].filter((part) => part !== null),
  );
  return (
    <form
      aria-label={t("translateRecording")}
      onSubmit={(event) => {
        event.preventDefault();
        if (language && model && connection && !start.isPending) start.mutate({ language, model });
      }}
    >
      <div className="grid gap-4 px-5 pt-3.5">
        {fixed === null ? (
          <div className="grid gap-1.5">
            <span id="translation-target" className="text-xs font-medium">
              {t("translateTo")}
            </span>
            <Select
              items={Object.fromEntries(targets.map((code) => [code, languageName(code)]))}
              value={language}
              onValueChange={setLanguage}
            >
              <SelectTrigger aria-labelledby="translation-target">
                <SelectValue placeholder={t("chooseLanguage")} />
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
          <span className="text-xs font-medium">{t("model")}</span>
          <ModelPicker
            field={{ label: t("translationModel"), wide: true }}
            local={connection?.reach === "this-computer"}
            requiresTools={false}
            value={connection ? model : null}
            onChoose={setChoice}
            open={picking}
            onOpenChange={setPicking}
          />
          <p className="text-xs/[18px] text-pretty text-muted-foreground">
            {destination ? t("sends", { scope, destination }) : t("translatesLocal", { scope })}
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
          {t("cancel")}
        </DialogClose>
        <Button
          type="submit"
          aria-busy={start.isPending}
          disabled={start.isPending || !language || !connection || !job}
        >
          {start.isPending ? <Spinner /> : null}
          {start.isPending ? t("starting") : t("translate")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function TranslateDialog() {
  const { t } = useTranslation("recording");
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
            {again ? t("translateAgain", { language: nameOf(again) }) : t("translateRecording")}
          </DialogTitle>
          {again ? (
            <DialogDescription>
              {t("replaceTranslationHint", { language: nameOf(again) })}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {translating ? <TranslateForm request={translating} onDone={closeTranslate} /> : null}
      </DialogContent>
    </Dialog>
  );
}
