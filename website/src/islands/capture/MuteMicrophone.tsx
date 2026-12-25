import { Mic01Icon, MicOff01Icon } from "@hugeicons/core-free-icons";
import { Button } from "@/components/ui/button";
import { Icon } from "../../components/Icon";
import { type ActiveCapture, isMuted, setMicrophone } from "../../demo/capture";

export function MuteMicrophone({
  recording,
  label,
  size,
}: {
  recording: ActiveCapture;
  label: string;
  size: "icon" | "icon-sm";
}) {
  if (recording.source === "microphone") return null;
  const muted = isMuted(recording);
  return (
    <Button
      variant={muted ? "destructive" : "outline"}
      size={size}
      title={label}
      aria-label={label}
      aria-pressed={muted}
      onClick={() => setMicrophone(muted)}
    >
      <Icon icon={muted ? MicOff01Icon : Mic01Icon} />
    </Button>
  );
}
