import { type ReactNode, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { interfaceLanguage } from "../i18n.ts";
import logo from "../assets/logo.svg";
import { contentViewport } from "../lib/content-scroll.ts";
import { useLanguagePreference } from "../lib/language-preference.ts";
import { useModelGroups } from "../lib/ask-models.ts";
import { cn } from "../lib/utils.ts";
import { AppContent } from "./app-content.tsx";
import { AppHeader } from "./app-header.tsx";
import { PrivacyNote } from "./ask-connect.tsx";
import { AiConnections } from "./ask-settings.tsx";
import { McpConnection } from "./mcp-connection.tsx";
import { OnboardingSetup } from "./onboarding-setup.tsx";
import { PageHeader } from "./page-header.tsx";
import { SegmentedChoice } from "./segmented-choice.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";

const steps = ["language", "setup", "ai"] as const;
type Step = (typeof steps)[number];

const rise =
  "animate-in fill-mode-backwards fade-in-0 duration-300 ease-snappy motion-safe:slide-in-from-bottom-1.5";

function StepDots({ step }: { step: Step }) {
  const { t } = useTranslation("common");
  const current = steps.indexOf(step);
  return (
    <div className="flex gap-1.5">
      <span className="sr-only">
        {t("onboarding.steps", { current: current + 1, total: steps.length })}
      </span>
      {steps.map((entry, index) => (
        <span
          key={entry}
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full transition-colors duration-200",
            index === current
              ? "bg-primary"
              : index < current
                ? "bg-highlight-strong"
                : "bg-border-strong",
          )}
        />
      ))}
    </div>
  );
}

function LanguageStep({ onNext }: { onNext: () => void }) {
  const { t } = useTranslation("common");
  const { preference, choose, storageError } = useLanguagePreference();
  return (
    <div className="grid min-h-[calc(100dvh-var(--app-header-height))] place-items-center px-5 pb-[10vh]">
      <div className="flex flex-col items-center">
        <img
          src={logo}
          alt={""}
          className="motion-safe:slide-in-from-bottom-1.5 h-14 animate-in duration-500 ease-snappy fade-in-0 fill-mode-backwards motion-safe:zoom-in-95"
        />
        <h1
          className={cn("mt-3.5 text-[28px]/[34px] font-[650] tracking-[-0.04em] delay-75", rise)}
        >
          movo
        </h1>
        <SegmentedChoice
          label={t("language")}
          className={cn("mt-7 delay-150", rise)}
          options={[
            ["pl", "Polski"],
            ["en", "English"],
          ]}
          value={preference === "auto" ? interfaceLanguage() : preference}
          onValueChange={choose}
        />
        {storageError ? (
          <p role="alert" className="mt-3 text-xs text-destructive">
            {t("storageError")}
          </p>
        ) : null}
        <Button size="lg" className={cn("mt-5 delay-200", rise)} onClick={onNext}>
          {t("onboarding.continue")}
        </Button>
      </div>
    </div>
  );
}

function AiStep({
  onDone,
  finishing,
  finishError,
}: {
  onDone: () => void;
  finishing: boolean;
  finishError: string | null;
}) {
  const { t } = useTranslation(["common", "ask"]);
  const { connections } = useModelGroups({ enabled: true });
  const connected = (connections.data?.length ?? 0) > 0;
  return (
    <>
      <PageHeader title={t("onboarding.aiTitle")} description={t("onboarding.aiDescription")} />
      <div className={cn("delay-75", rise)}>
        <AiConnections />
      </div>
      <div className={cn("mt-6 delay-150", rise)}>
        <PrivacyNote>{t("ask:askPrivacy")}</PrivacyNote>
        <McpConnection collapsible />
      </div>
      {finishError ? (
        <p role="alert" className="mt-4 text-xs/[18px] wrap-anywhere text-destructive">
          {finishError}
        </p>
      ) : null}
      <div className="sticky bottom-0 mt-2 flex justify-end bg-linear-to-t from-background from-60% to-transparent pt-6 pb-5">
        <Button
          variant={connected ? "default" : "outline"}
          size="lg"
          aria-busy={finishing}
          disabled={finishing}
          onClick={onDone}
        >
          {finishing ? <Spinner /> : null}
          {connected ? t("onboarding.done") : t("onboarding.skip")}
        </Button>
      </div>
    </>
  );
}

function StepColumn({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-[680px] px-5 pt-[max(2.25rem,9vh)]">{children}</main>;
}

export function Onboarding({
  onDone,
  finishing = false,
  finishError = null,
}: {
  onDone: () => void;
  finishing?: boolean;
  finishError?: string | null;
}) {
  const [step, setStep] = useState<Step>("language");
  const [backward, setBackward] = useState(false);
  const moved = useRef(false);
  const focusStep = useCallback((element: HTMLDivElement | null) => {
    if (element && moved.current) element.focus({ preventScroll: true });
  }, []);
  const go = (next: Step) => {
    moved.current = true;
    contentViewport().scrollTo({ top: 0 });
    setBackward(steps.indexOf(next) < steps.indexOf(step));
    setStep(next);
  };
  return (
    <>
      <AppHeader center={<StepDots step={step} />} />
      <AppContent>
        <div
          key={step}
          ref={focusStep}
          tabIndex={-1}
          className={cn(
            "animate-in duration-300 ease-snappy fade-in-0 outline-none motion-safe:blur-in-2",
            backward ? "motion-safe:slide-in-from-left-4" : "motion-safe:slide-in-from-right-4",
          )}
        >
          {step === "language" ? (
            <LanguageStep onNext={() => go("setup")} />
          ) : step === "setup" ? (
            <StepColumn>
              <OnboardingSetup onBack={() => go("language")} onNext={() => go("ai")} />
            </StepColumn>
          ) : (
            <StepColumn>
              <AiStep onDone={onDone} finishing={finishing} finishError={finishError} />
            </StepColumn>
          )}
        </div>
      </AppContent>
    </>
  );
}
