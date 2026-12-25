import {
  CallIcon,
  ComputerIcon,
  Mic01Icon,
  PlayIcon,
  PodcastIcon,
} from "@hugeicons/core-free-icons";
import type { CustomProperties } from "@/css-properties";
import { Icon } from "../../components/Icon";
import { metadata } from "../../demo/metadata";
import { type CaptureSource, isCaptureApp } from "../../demo/recordings/captured";

const icons = {
  call: CallIcon,
  podcasts: PodcastIcon,
  video: PlayIcon,
  system: ComputerIcon,
  microphone: Mic01Icon,
};

export function AppBadge({ source }: { source: CaptureSource }) {
  if (!isCaptureApp(source)) return <Icon icon={icons[source]} />;
  return (
    <span className="badge" style={{ "--hue": metadata[source].hue } satisfies CustomProperties}>
      <Icon icon={icons[source]} />
    </span>
  );
}
