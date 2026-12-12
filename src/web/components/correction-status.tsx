import { useTranslation } from "react-i18next";
import { jobError } from "../lib/errors.ts";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { correctionActive } from "../../shared/contracts/corrections.ts";
import { passageProgress, useCorrection } from "../lib/correction.ts";
import { useUndoChange } from "../lib/transcript-change.ts";
import { Spinner } from "./spinner.tsx";
import { StatusRow } from "./translation-status.tsx";
import { Button } from "./ui/button.tsx";

export function CorrectionStatusLine({
  mediaId,
  revision,
  onShowChanges,
}: {
  mediaId: string;
  revision: number;
  onShowChanges: (revision: number) => void;
}) {
  const { t } = useTranslation("settings");

  const { status, justFinished, startError, resume, stop } = useCorrection(mediaId, revision);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const key = status ? `${status.attempt}:${status.status}` : null;
  const dismiss = () => setDismissed(key);
  const undo = useUndoChange(mediaId, dismiss);
  if (!status) return startError ? <Failure message={startError.message} /> : null;
  if (dismissed === key) return null;
  const model = status.modelName ?? t("model");
  const stopButton = (
    <Button
      variant="ghost"
      size="sm"
      aria-busy={stop.isPending}
      disabled={stop.isPending}
      onClick={() => stop.mutate(status.attempt)}
    >
      {stop.isPending ? <Spinner /> : null}
      {t("stop")}
    </Button>
  );
  const restartButton = (label: string) => (
    <Button
      variant="outline"
      size="sm"
      aria-busy={resume.isPending}
      disabled={resume.isPending}
      onClick={() => resume.mutate(status.attempt)}
    >
      {resume.isPending ? <Spinner /> : null}
      {label}
    </Button>
  );
  const row = (() => {
    if (correctionActive(status)) {
      if (status.status === "queued" || status.total === 0)
        return (
          <StatusRow
            marker="working"
            title={t("waiting")}
            detail={t("startsWhenAvailable")}
            action={stopButton}
          />
        );
      if (status.done >= status.total)
        return (
          <StatusRow
            marker="working"
            title={t("correcting")}
            detail={t("savingCorrections")}
            action={stopButton}
          />
        );
      return (
        <StatusRow
          marker="working"
          title={t("correcting")}
          detail={t("keepReading", { progress: passageProgress(status.done, status.total) })}
          progress={status.done > 0 ? Math.round((status.done / status.total) * 100) : undefined}
          action={stopButton}
        />
      );
    }
    if (status.status === "failed")
      return (
        <StatusRow
          marker="failed"
          title={t("correctionFailed")}
          detail={status.error ? jobError(status.error) : t("noResponse")}
          action={
            status.noModel ? (
              <Button variant="outline" size="sm" render={<Link to="/settings" hash="ask" />}>
                {t("openSettings")}
              </Button>
            ) : (
              restartButton(t("tryAgain"))
            )
          }
          onDismiss={dismiss}
        />
      );
    if (status.status === "cancelled" || status.status === "interrupted")
      return (
        <StatusRow
          marker="paused"
          title={t("correctionStopped")}
          detail={
            status.done > 0
              ? t("resumeFrom", { progress: passageProgress(status.done, status.total) })
              : t("noCorrections")
          }
          action={restartButton(t("continue"))}
          onDismiss={dismiss}
        />
      );
    if (!justFinished) return null;
    const corrected = status.correctedCount ?? 0;
    const changed = status.resultRevision;
    return corrected > 0 && changed !== null ? (
      <StatusRow
        marker="ready"
        title={t("corrected", { count: corrected })}
        detail={t("byModel", { model })}
        action={
          <>
            {revision === changed ? (
              <Button
                variant="ghost"
                size="sm"
                aria-busy={undo.isPending}
                disabled={undo.isPending}
                onClick={() => undo.mutate(changed)}
              >
                {undo.isPending ? <Spinner /> : null}
                {t("undo")}
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => onShowChanges(changed)}>
              {t("showChanges")}
            </Button>
          </>
        }
        onDismiss={dismiss}
      />
    ) : (
      <StatusRow
        marker="ready"
        title={t("noCorrectionNeeded")}
        detail={t("nothingToFix", { model })}
        onDismiss={dismiss}
      />
    );
  })();
  if (!row) return null;
  const failure = stop.error ?? undo.error ?? startError;
  return (
    <div className="grid gap-1.5">
      {row}
      {failure ? <Failure message={failure.message} /> : null}
    </div>
  );
}

function Failure({ message }: { message: string }) {
  return (
    <p role="alert" className="px-1 text-xs wrap-anywhere text-destructive">
      {message}
    </p>
  );
}
