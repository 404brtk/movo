import { FileExportIcon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Icon } from "../../components/Icon";
import { clock } from "../../demo/data";
import type { Language, Recording } from "../../demo/recording";
import { lasts, transcriptFile, type TranscriptFormat } from "../../demo/reading";
import type { Locale, Messages } from "../../i18n/en";
import { fill } from "../../i18n/fill";

const formats: TranscriptFormat[] = ["TXT", "SRT", "VTT"];

function saveTranscript(
  format: TranscriptFormat,
  recording: Recording,
  name: string,
  language: Language,
  called: (speaker: string) => string,
) {
  const spoken = recording.lines.map((each) => ({
    start: each.time,
    end: each.time + lasts(each),
    speaker: called(each.speaker),
    text: each[language],
  }));
  const url = URL.createObjectURL(
    new Blob([transcriptFile(format, spoken, clock)], { type: "text/plain" }),
  );
  Object.assign(document.createElement("a"), {
    href: url,
    download: `${name}.${format.toLowerCase()}`,
  }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportMenu({
  t,
  text,
  locale,
  recording,
  language,
  called,
}: {
  t: Messages["demo"];
  text: Messages["reader"];
  locale: Locale;
  recording: Recording;
  language: Language;
  called: (speaker: string) => string;
}) {
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger
          render={<DropdownMenuTrigger render={<Button variant="ghost" size="icon" />} />}
          aria-label={t.exportTranscript}
        >
          <Icon icon={FileExportIcon} />
        </TooltipTrigger>
        <TooltipContent>{t.exportTranscript}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        id="m-out"
        aria-label={t.exportTranscript}
        sideOffset={6}
        className="reader-menu"
      >
        {formats.map((format) => (
          <DropdownMenuItem
            key={format}
            onClick={() =>
              saveTranscript(format, recording, recording.title[locale], language, called)
            }
          >
            {fill(text.download, { format })}
            <span>{text.formats[format]}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
