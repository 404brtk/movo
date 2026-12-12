import { type ReactNode, useId } from "react";
import { Link01Icon, Wrench01Icon } from "@hugeicons/core-free-icons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { createFileRoute } from "@tanstack/react-router";
import { AskSettings } from "../components/ask-settings.tsx";
import { CorrectionRow } from "../components/correction-row.tsx";
import { DictionaryRow } from "../components/dictionary-row.tsx";
import { ListSkeleton } from "../components/list-skeleton.tsx";
import { MediaToolsSetup } from "../components/media-tools-setup.tsx";
import { ModelRow } from "../components/model-row.tsx";
import { PageHeader } from "../components/page-header.tsx";
import { SearchByMeaningRow } from "../components/search-by-meaning-row.tsx";
import { SpeakerLabels } from "../components/speaker-labels.tsx";
import { ToolRow } from "../components/tool-row.tsx";
import { Button } from "../components/ui/button.tsx";
import { Switch } from "../components/ui/switch.tsx";
import { WindowSettings } from "../components/window-settings.tsx";
import { notificationsEnabled, setNotifications } from "../lib/desktop-notifications.ts";
import { YtdlpSetup } from "../components/ytdlp-setup.tsx";
import { mediaToolsOptions, modelsOptions, ytdlpOptions } from "../lib/api.ts";

export const Route = createFileRoute("/settings")({ component: Settings });

function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id?: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className="mt-10">
      <h2 id={headingId} className="text-[17px]/6 font-semibold tracking-[-0.01em]">
        {title}
      </h2>
      {description ? (
        <p className="mt-0.5 text-[13px]/5 text-pretty text-muted-foreground">{description}</p>
      ) : null}
      {children}
    </section>
  );
}

function DesktopSettings() {
  const id = useId();
  const choice = useMutation({ mutationFn: setNotifications });
  return (
    <SettingsSection title="Desktop">
      <div className="mt-2 flex items-center gap-3.5 py-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block text-[13.5px] font-medium">
            System notifications
          </label>
          <p
            id={`${id}-description`}
            className="mt-px text-xs/[18px] text-pretty text-muted-foreground"
          >
            Show transcription and download results when movo is in the background. Notifications
            can include recording titles.
          </p>
          {choice.error ? (
            <p role="alert" className="text-xs text-destructive">
              {choice.error.message}
            </p>
          ) : null}
        </div>
        <Switch
          id={id}
          checked={choice.isPending ? choice.variables : notificationsEnabled()}
          disabled={choice.isPending}
          aria-describedby={`${id}-description`}
          onCheckedChange={(enabled) => choice.mutate(enabled)}
        />
      </div>
      <WindowSettings />
    </SettingsSection>
  );
}

function Settings() {
  const models = useQuery(modelsOptions);
  const searchModel = models.data?.models.find((model) => model.role === "search");
  return (
    <main className="mx-auto max-w-[800px] px-5 pt-9 pb-16">
      <PageHeader
        title="Settings"
        description="What Movo uses to add, transcribe and search recordings on this computer, and the models Ask answers with."
      />
      <SettingsSection
        title="Adding recordings"
        description="Needed to import files and to save recordings from links."
      >
        <ul className="mt-2">
          <ToolRow
            icon={Wrench01Icon}
            name="media tools"
            title="Media tools"
            description="Reads files and prepares audio"
            options={mediaToolsOptions}
            tools={(status) => ({ FFprobe: status.ffprobe, FFmpeg: status.ffmpeg })}
            setup={MediaToolsSetup}
          />
          <ToolRow
            icon={Link01Icon}
            name="yt-dlp"
            title="yt-dlp"
            description="Downloads video and podcast links"
            options={ytdlpOptions}
            tools={(status) => ({ "yt-dlp": status.ytdlp })}
            setup={YtdlpSetup}
          />
        </ul>
      </SettingsSection>
      <SettingsSection
        title="Transcription"
        description="Runs on this computer. Recordings never leave it."
      >
        {models.isPending ? <ListSkeleton label="Loading models" /> : null}
        {models.isError ? (
          <div role="alert" className="mt-4 space-y-4 rounded-lg border p-6">
            <p className="text-sm">{models.error.message}</p>
            <Button variant="outline" onClick={() => void models.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}
        {models.data ? (
          <ul className="mt-2">
            {models.data.models
              .filter((model) => model.role === "transcription")
              .map((model) => (
                <ModelRow key={model.id} model={model} />
              ))}
            <SpeakerLabels catalog={models.data} />
          </ul>
        ) : null}
        <ul className="mt-3">
          <DictionaryRow />
          {models.data ? <CorrectionRow catalog={models.data} /> : null}
        </ul>
      </SettingsSection>
      <SettingsSection title="Library search">
        {searchModel ? (
          <ul className="mt-2">
            <SearchByMeaningRow model={searchModel} />
          </ul>
        ) : null}
      </SettingsSection>
      <SettingsSection
        id="ask"
        title="Ask"
        description="Answers questions about your recordings with a model you connect."
      >
        <AskSettings />
      </SettingsSection>
      {isTauri() ? <DesktopSettings /> : null}
    </main>
  );
}
