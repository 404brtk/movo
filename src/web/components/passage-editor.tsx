import { useTranslation } from "react-i18next";
import { useState } from "react";
import { maxEditCharacters } from "../../shared/contracts/transcriptions.ts";
import type { TranscriptPassage } from "../../shared/transcript-passages.ts";
import { formatDuration } from "../lib/format.ts";
import { modifierKey } from "../lib/platform.ts";
import { useTranscriptChange } from "../lib/transcript-change.ts";
import type { TranscriptVersion } from "../lib/transcript-version.ts";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Kbd } from "./ui/kbd.tsx";
import { Textarea } from "./ui/textarea.tsx";

const focusAtEnd = (input: HTMLTextAreaElement | null) => {
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
};

export interface TranslationSource {
  originalName: string;
  translationName: string;
  textAt: (startMs: number, endMs: number) => string;
}

export function PassageEditor({
  version,
  revision,
  original,
  passage,
  onClose,
}: {
  version: TranscriptVersion;
  revision: number;
  original: TranslationSource | undefined;
  passage: TranscriptPassage;
  onClose: () => void;
}) {
  const { t } = useTranslation("transcript");
  const current = { revision, firstWord: passage.firstWord, wordCount: passage.words.length };
  const [text, setText] = useState(passage.text);
  const [target, setTarget] = useState(current);
  const save = useTranscriptChange(version, (value: string) =>
    version.edit({ ...target, text: value }),
  );
  const originalText = original?.textAt(passage.startMs, passage.endMs);
  const stale = target.revision !== revision;
  const submit = () => {
    if (!save.isPending && !stale) save.mutate(text, { onSuccess: onClose });
  };
  const hintId = `passage-hint-${passage.firstWord}`;
  const errorId = `passage-error-${passage.firstWord}`;
  return (
    <form
      aria-label={t("editPassageAt", { time: formatDuration(passage.startMs / 1000) })}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Textarea
        ref={focusAtEnd}
        aria-label={t("passageText")}
        aria-describedby={save.isError ? `${hintId} ${errorId}` : hintId}
        aria-invalid={save.isError || undefined}
        maxLength={maxEditCharacters}
        value={text}
        disabled={save.isPending}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !save.isPending) {
            event.preventDefault();
            onClose();
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
        className="mt-1.5 min-h-[92px] rounded-[9px] px-2.5 py-2 text-[17px]/7 md:text-[17px]/7"
      />
      {original ? (
        <div className="mt-2 space-y-1.5">
          {originalText ? (
            <p className="rounded-[9px] bg-subtle px-2.5 py-2 text-[13px]/5 wrap-anywhere text-muted-foreground">
              <span className="font-medium text-foreground">
                {t("originalText", { language: original.originalName })}
              </span>{" "}
              {originalText}
            </p>
          ) : null}
          <p className="text-xs text-pretty text-muted-foreground">
            {t("translationEditHint", {
              language: original.translationName,
              original: original.originalName,
            })}
          </p>
        </div>
      ) : null}
      {save.isError && !stale ? (
        <p id={errorId} role="alert" className="mt-2 text-[13px]/5 wrap-anywhere text-destructive">
          {save.error.message}
        </p>
      ) : null}
      {stale ? (
        <div
          role="alert"
          className="mt-2.5 space-y-2.5 rounded-[10px] bg-subtle p-3 text-[13px]/5 shadow-[inset_0_0_0_1px_var(--color-border)]"
        >
          <p className="wrap-anywhere">{t("conflict", { text: passage.text })}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              save.reset();
              setTarget(current);
            }}
          >
            {t("keepMyText")}
          </Button>
        </div>
      ) : null}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <p id={hintId} className="text-xs text-muted-foreground">
          <span className="pointer-coarse:hidden">
            <Kbd>{modifierKey}</Kbd> <Kbd>Enter</Kbd> {t("saveHint")} <Kbd>Esc</Kbd>{" "}
            {t("cancelHint")}
          </span>
          <span className="sr-only">{t("removeHint")}</span>
        </p>
        <div className="ml-auto flex gap-1.5">
          <Button variant="ghost" size="sm" disabled={save.isPending} onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            type="submit"
            size="sm"
            aria-busy={save.isPending}
            disabled={save.isPending || stale}
          >
            {save.isPending ? <Spinner /> : null}
            {save.isPending ? t("saving") : t("savePassage")}
          </Button>
        </div>
      </div>
    </form>
  );
}
