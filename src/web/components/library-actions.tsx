import { isTauri } from "@tauri-apps/api/core";
import { CaptureAudio } from "./capture-audio.tsx";
import { DownloadLink } from "./download-link.tsx";
import { ImportMedia } from "./import-media.tsx";

export function LibraryActions() {
  return (
    <div className="flex gap-2">
      <DownloadLink />
      {isTauri() ? <CaptureAudio /> : null}
      <ImportMedia />
    </div>
  );
}
