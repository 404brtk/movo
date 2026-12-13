import { MediaToolsStatus } from "../../shared/contracts/media-tools.ts";
import { errorMessage } from "../media/error.ts";
import { createManagedTools, type ManagedToolsOptions } from "./managed.ts";
import { mediaToolsCatalog } from "./packages.ts";
import { selectPackage } from "./targets.ts";

export interface MediaToolsConfig {
  dataDirectory: string;
  ffprobePath?: string | undefined;
  ffmpegPath?: string | undefined;
}

export function createMediaTools(
  config: MediaToolsConfig,
  { build = selectPackage(mediaToolsCatalog), ...options }: Partial<ManagedToolsOptions> = {},
) {
  return createManagedTools(
    {
      name: errorMessage("mediaTools"),
      directory: "ffmpeg",
      manualSetup: errorMessage("manualTools"),
      status: MediaToolsStatus,
      executables: {
        ffprobe: {
          label: "FFprobe",
          filename: "ffprobe",
          setting: "FFPROBE_PATH",
          configuredPath: config.ffprobePath,
          versionArguments: ["-version"],
          readVersion: (output) => /^ffprobe version (\S+)/u.exec(output)?.[1],
        },
        ffmpeg: {
          label: "FFmpeg",
          filename: "ffmpeg",
          setting: "FFMPEG_PATH",
          configuredPath: config.ffmpegPath,
          versionArguments: ["-version"],
          readVersion: (output) => /^ffmpeg version (\S+)/u.exec(output)?.[1],
        },
      },
    },
    config.dataDirectory,
    { build, ...options },
  );
}

export type MediaTools = ReturnType<typeof createMediaTools>;
