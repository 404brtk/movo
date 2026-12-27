import { jobError } from "../lib/errors.ts";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  CpuIcon,
  RefreshIcon,
  Wrench01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type {
  TranscriptionJob,
  TranscriptionPhase,
} from "../../shared/contracts/transcriptions.ts";
import { modelsOptions } from "../lib/api.ts";
import { formatDevice } from "../lib/format.ts";
import { formatDayAndTime } from "../lib/library-view.ts";
import { cn } from "../lib/utils.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { MediaToolsSetup } from "./media-tools-setup.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover.tsx";
import { Progress } from "./ui/progress.tsx";

const phaseOrder: TranscriptionPhase[] = [
  "queued",
  "preparing",
  "loading",
  "transcribing",
  "speakers",
  "finished",
];

export function NoTranscriptCard({
  title,
  description,
  action,
  pending,
  onStart,
}: {
  title: string;
  description: string;
  action: string;
  pending: boolean;
  onStart: () => void;
}) {
  const { t } = useTranslation("transcript");
  const models = useQuery(modelsOptions);
  const model = models.data?.models.find((entry) => entry.id === models.data.transcriptionModelId);
  return (
    <section
      aria-labelledby="transcription-state"
      className="flex items-start gap-[18px] rounded-2xl bg-linear-to-b from-tint to-background to-70% p-7 shadow-[inset_0_0_0_1px_oklch(0.62_0.195_257/0.12)] max-sm:flex-col max-sm:p-5"
    >
      <span className="mt-px shrink-0">
        <AccentIcon icon={CpuIcon} size={30} />
      </span>
      <div>
        <h2 id="transcription-state" className="text-[17px]/6 font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        <p className="mt-1 max-w-[460px] text-[13.5px]/[21px] text-pretty text-muted-foreground">
          {description}
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button aria-busy={pending} disabled={pending} onClick={onStart}>
            {pending ? <Spinner /> : null}
            {pending ? t("starting") : action}
          </Button>
          {model && model.state !== "ready" ? (
            <Link
              to="/settings"
              className="rounded-sm text-xs text-muted-foreground underline decoration-border-strong underline-offset-3 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t("downloadModel", { model: model.name })}
            </Link>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function StepMarker({ state }: { state: "done" | "current" | "pending" }) {
  return (
    <span className="mt-px grid size-[18px] shrink-0 place-items-center">
      {state === "done" ? (
        <AccentIcon icon={CheckmarkCircle02Icon} size={18} />
      ) : state === "current" ? (
        <span className="size-[15px] animate-spin rounded-full step-arc [animation-duration:900ms] motion-reduce:[animation-duration:2.4s]" />
      ) : (
        <span className="size-[15px] rounded-full shadow-[inset_0_0_0_1.25px_var(--color-border-strong)]" />
      )}
    </span>
  );
}

export function TranscribingCard({
  job,
  cancelling,
  onCancel,
}: {
  job: TranscriptionJob;
  cancelling: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation("transcript");
  const steps = [
    { phase: "preparing", label: t("preparing") },
    { phase: "loading", label: t("loadingModel") },
    { phase: "transcribing", label: t("transcribing") },
    { phase: "speakers", label: t("identifying") },
  ] as const satisfies readonly { phase: TranscriptionPhase; label: string }[];
  const shownSteps = steps.filter(
    (step) => step.phase !== "speakers" || job.speakerModelId !== null,
  );
  const position = phaseOrder.indexOf(job.phase);
  const queued = job.phase === "queued";
  const currentStep = steps[position - 1]?.label;
  return (
    <section
      aria-labelledby="transcription-state"
      className="rounded-2xl px-7 py-6 shadow-card max-sm:px-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="transcription-state" className="text-[17px]/6 font-semibold tracking-[-0.01em]">
            {queued ? t("waiting") : t("transcribing")}
          </h2>
          <p className="mt-1 text-[13px]/5 text-pretty text-muted-foreground">
            {queued ? t("waitingHint") : t("workingHint")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="-mt-0.5 -mr-2.5"
          aria-busy={cancelling}
          disabled={cancelling}
          onClick={onCancel}
        >
          {cancelling ? <Spinner /> : null}
          {cancelling ? t("cancelling") : t("cancelTranscription")}
        </Button>
      </div>
      <output className="sr-only">{queued ? t("waiting") : currentStep}</output>
      <ol aria-label={t("progress")} className="mt-5 grid gap-3.5">
        {shownSteps.map((step, index) => {
          const state =
            position > index + 1 ? "done" : position === index + 1 ? "current" : "pending";
          const shownDevice =
            state !== "current"
              ? null
              : step.phase === "transcribing"
                ? job.device
                : step.phase === "speakers"
                  ? job.speakerDevice
                  : null;
          const shownProgress =
            state === "current" && step.phase === "speakers" ? job.phaseProgress : null;
          return (
            <li
              key={step.phase}
              aria-current={state === "current" ? "step" : undefined}
              className={cn(
                "relative flex items-start gap-3 text-[13.5px]/5",
                "not-last:after:absolute not-last:after:top-[23px] not-last:after:-bottom-3 not-last:after:left-[8.5px] not-last:after:w-px not-last:after:rounded-full not-last:after:bg-input",
                state === "done" &&
                  "text-muted-foreground not-last:after:bg-linear-to-b not-last:after:from-primary-from not-last:after:to-primary-to",
                state === "current" && "font-medium",
                state === "pending" && "text-muted-foreground/70",
              )}
            >
              <StepMarker state={state} />
              <div className="min-w-0 flex-1">
                {state === "current" ? `${step.label}…` : step.label}
                {state === "done" ? <span className="sr-only">{t("done")}</span> : null}
                {shownDevice ? (
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {t("on")} {formatDevice(shownDevice)}
                  </span>
                ) : null}
                {shownProgress === null ? null : (
                  <div className="mt-2 flex max-w-[280px] items-center gap-2.5">
                    <Progress aria-label={step.label} value={shownProgress} className="flex-1" />
                    <span className="w-[4ch] text-right text-xs font-normal text-muted-foreground tabular-nums">
                      {shownProgress}%
                    </span>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function FailedTranscriptionCard({
  job,
  retrying,
  onRetry,
}: {
  job: TranscriptionJob;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation("transcript");
  const [showTools, setShowTools] = useState(false);
  const attempt = formatDayAndTime(job.updatedAt, " at ");
  return (
    <section
      role="alert"
      aria-labelledby="transcription-state"
      className="flex gap-4 rounded-2xl bg-linear-to-b from-destructive-subtle to-background to-75% px-7 py-6 shadow-[inset_0_0_0_1px_oklch(0.62_0.25_25/0.2)] max-sm:flex-col max-sm:px-5"
    >
      <span className="mt-px shrink-0">
        <AccentIcon icon={Alert02Icon} size={24} tone="danger" />
      </span>
      <div className="min-w-0">
        <h2 id="transcription-state" className="text-[17px]/6 font-semibold tracking-[-0.01em]">
          {job.status === "interrupted" ? t("interrupted") : t("incomplete")}
        </h2>
        {job.error ? (
          <p className="mt-1 max-w-[480px] text-[13.5px]/[21px] text-pretty wrap-anywhere">
            {jobError(job.error)}
          </p>
        ) : null}
        <p className="mt-2 text-xs text-muted-foreground">
          {job.device
            ? t("lastAttemptDevice", { device: formatDevice(job.device), attempt })
            : t("lastAttempt", { attempt })}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button aria-busy={retrying} disabled={retrying} onClick={onRetry}>
            {retrying ? (
              <Spinner />
            ) : (
              <HugeiconsIcon icon={RefreshIcon} data-icon="inline-start" aria-hidden="true" />
            )}
            {retrying ? t("retrying") : t("retryTranscription")}
          </Button>
          <Popover open={showTools} onOpenChange={setShowTools}>
            <PopoverTrigger render={<Button variant="outline" />}>
              <HugeiconsIcon icon={Wrench01Icon} data-icon="inline-start" aria-hidden="true" />
              {t("tools")}
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[380px] max-w-[calc(100vw-2rem)] gap-0">
              <MediaToolsSetup
                mode="panel"
                readyMessage={t("canRetry")}
                onClose={() => setShowTools(false)}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </section>
  );
}
