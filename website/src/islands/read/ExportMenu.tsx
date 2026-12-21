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
import { transcriptFile, type SpokenLine, type TranscriptFormat } from "../../demo/reading";
import type { Messages } from "../../i18n/en";
import { fill } from "../../i18n/fill";

const formats: TranscriptFormat[] = ["TXT", "SRT", "VTT"];

function saveTranscript(format: TranscriptFormat, name: string, lines: SpokenLine[]) {
  const url = URL.createObjectURL(
    new Blob([transcriptFile(format, lines, clock)], { type: "text/plain" }),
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
  filename,
  getLines,
}: {
  t: Messages["demo"];
  text: Messages["reader"];
  filename: string;
  getLines: () => SpokenLine[];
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
            onClick={() => saveTranscript(format, filename, getLines())}
          >
            {fill(text.download, { format })}
            <span>{text.formats[format]}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
