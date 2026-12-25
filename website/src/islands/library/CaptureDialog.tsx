import { useId, useRef, useState, type RefObject } from "react";
import { AudioWave01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Icon } from "../../components/Icon";
import { setMicrophone, startCapture } from "../../demo/capture";
import {
  type CaptureSource,
  captureApps,
  captureSources,
  isCaptureSource,
} from "../../demo/recordings/captured";
import type { Locale, Messages } from "../../i18n/en";
import { AppBadge } from "../capture/AppBadge";
import { useMicrophone } from "../capture/useCapture";
import { RoomDialog } from "./RoomDialog";

function SourceRow({
  source,
  label,
  description,
}: {
  source: CaptureSource;
  label: string;
  description?: string;
}) {
  return (
    <label className="source" htmlFor={`source-${source}`}>
      <RadioGroupItem id={`source-${source}`} value={source} />
      <AppBadge source={source} />
      <span>
        {label}
        {description && <small>{description}</small>}
      </span>
    </label>
  );
}

export function CaptureDialog({
  t,
  closeLabel,
  locale,
  recording,
  trigger,
  container,
}: {
  t: Messages["listening"];
  closeLabel: string;
  locale: Locale;
  recording: boolean;
  trigger: RefObject<HTMLButtonElement | null>;
  container: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<CaptureSource>("call");
  const microphone = useMicrophone();
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <RoomDialog
      trigger={
        <Button ref={trigger} variant="outline" disabled={recording} focusableWhenDisabled>
          <Icon icon={AudioWave01Icon} position="inline-start" />
          {t.button}
        </Button>
      }
      title={t.button}
      closeLabel={closeLabel}
      open={open}
      setOpen={setOpen}
      container={container}
      initialFocus={() => list.current?.querySelector<HTMLElement>("[data-checked]") ?? true}
      submit={() => {
        setOpen(false);
        startCapture(source);
      }}
    >
      <p className="about-capture">{t.description}</p>
      <RadioGroup
        ref={list}
        aria-label={t.source}
        className="-mx-3 w-auto gap-0.5"
        value={source}
        onValueChange={(value) => {
          if (typeof value === "string" && isCaptureSource(value)) setSource(value);
        }}
      >
        <SourceRow
          source="system"
          label={captureSources.system[locale]}
          description={microphone ? t.systemDescriptionPaused : t.systemDescription}
        />
        <SourceRow
          source="microphone"
          label={t.microphoneOnly}
          description={t.microphoneOnlyDescription}
        />
        <small className="playing-now">{t.playingNow}</small>
        {captureApps.map((app) => (
          <SourceRow key={app} source={app} label={captureSources[app][locale]} />
        ))}
      </RadioGroup>
      <div className={source === "microphone" ? "with-microphone invisible" : "with-microphone"}>
        <label htmlFor={id}>{t.microphone}</label>
        <Switch id={id} checked={microphone} onCheckedChange={setMicrophone} />
      </div>
      <div className="decide">
        <DialogClose render={<Button variant="ghost" />}>{t.cancel}</DialogClose>
        <Button type="submit">
          <Icon icon={AudioWave01Icon} position="inline-start" />
          {t.start}
        </Button>
      </div>
    </RoomDialog>
  );
}
