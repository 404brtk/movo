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
  const { status, justFinished, startError, resume, stop } = useCorrection(mediaId, revision);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const key = status ? `${status.attempt}:${status.status}` : null;
  const dismiss = () => setDismissed(key);
  const undo = useUndoChange(mediaId, dismiss);
  if (!status) return startError ? <Failure message={startError.message} /> : null;
  if (dismissed === key) return null;
  const model = status.modelName ?? "the model";
  const stopButton = (
    <Button
      variant="ghost"
      size="sm"
      aria-busy={stop.isPending}
      disabled={stop.isPending}
      onClick={() => stop.mutate(status.attempt)}
    >
      {stop.isPending ? <Spinner /> : null}
      Stop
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
            title="Waiting to correct the transcript"
            detail="It starts as soon as the model is free."
            action={stopButton}
          />
        );
      if (status.done >= status.total)
        return (
          <StatusRow
            marker="working"
            title="Correcting the transcript…"
            detail="Saving the corrections."
            action={stopButton}
          />
        );
      return (
        <StatusRow
          marker="working"
          title="Correcting the transcript…"
          detail={`${passageProgress(status.done, status.total)}. You can keep reading.`}
          progress={status.done > 0 ? Math.round((status.done / status.total) * 100) : undefined}
          action={stopButton}
        />
      );
    }
    if (status.status === "failed")
      return (
        <StatusRow
          marker="failed"
          title="Couldn't correct the transcript"
          detail={status.error ?? "The model stopped answering."}
          action={
            status.noModel ? (
              <Button variant="outline" size="sm" render={<Link to="/settings" hash="ask" />}>
                Open Settings
              </Button>
            ) : (
              restartButton("Try again")
            )
          }
          onDismiss={dismiss}
        />
      );
    if (status.status === "cancelled" || status.status === "interrupted")
      return (
        <StatusRow
          marker="paused"
          title="Correction stopped"
          detail={
            status.done > 0
              ? `${passageProgress(status.done, status.total)}. Continue picks up from there.`
              : "Nothing is corrected yet."
          }
          action={restartButton("Continue")}
          onDismiss={dismiss}
        />
      );
    if (!justFinished) return null;
    const corrected = status.correctedCount ?? 0;
    const changed = status.resultRevision;
    return corrected > 0 && changed !== null ? (
      <StatusRow
        marker="ready"
        title={`Corrected ${corrected} ${corrected === 1 ? "place" : "places"}`}
        detail={`By ${model}.`}
        action={
          <>
            {revision === changed ? (
              <Button
                variant="ghost"
                size="sm"
                aria-busy={undo.isPending}
                disabled={undo.isPending}
                onClick={() => undo.mutate({ revision: changed, target: changed - 1 })}
              >
                {undo.isPending ? <Spinner /> : null}
                Undo
              </Button>
            ) : null}
            <Button size="sm" variant="outline" onClick={() => onShowChanges(changed)}>
              Show changes
            </Button>
          </>
        }
        onDismiss={dismiss}
      />
    ) : (
      <StatusRow
        marker="ready"
        title="No corrections needed"
        detail={`${model} found nothing to fix.`}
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
