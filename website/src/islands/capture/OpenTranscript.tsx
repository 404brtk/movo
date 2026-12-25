import { Button } from "@/components/ui/button";
import { openPassage } from "../../demo/navigation";
import type { CaptureSource } from "../../demo/recordings/captured";

export function OpenTranscript({ source, label }: { source: CaptureSource; label: string }) {
  return (
    <Button variant="outline" className="self-start" onClick={() => openPassage(source, 0)}>
      {label}
    </Button>
  );
}
