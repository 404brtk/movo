import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { correctionActive } from "../../shared/contracts/corrections.ts";
import { useCorrection } from "../lib/correction.ts";
import { Spinner } from "./spinner.tsx";
import { StatusRow } from "./translation-status.tsx";
import { Button } from "./ui/button.tsx";

const passages = (done: number, total: number) =>
  `${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${total === 1 ? "passage" : "passages"}`;

export function CorrectionStatusLine({
  mediaId,
  revision,
  onShowChanges,
}: {
  mediaId: string;
  revision: number;
  onShowChanges: (revision: number) => void;
}) {
  const { status, justFinished, startError, start, stop } = useCorrection(mediaId, revision);
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!status) return startError ? <Failure message={startError.message} /> : null;
  const key = `${status.attempt}:${status.status}`;
  if (dismissed === key) return null;
  const dismiss = () => setDismissed(key);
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
      aria-busy={start.isPending}
      disabled={start.isPending}
      onClick={() => start.mutate()}
    >
      {start.isPending ? <Spinner /> : null}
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
            detail={`It starts as soon as ${model} is free.`}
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
          detail={`${passages(status.done, status.total)} checked by ${model}. You can keep reading.`}
          progress={Math.round((status.done / status.total) * 100)}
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
              ? `${passages(status.done, status.total)} are checked. Continue picks up from there.`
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
        detail={`By ${model}. Undo them together from History.`}
        action={
          <Button size="sm" variant="outline" onClick={() => onShowChanges(changed)}>
            Show changes
          </Button>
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
  const failure = stop.error ?? startError;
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
