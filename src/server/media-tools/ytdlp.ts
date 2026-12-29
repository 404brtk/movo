import { YtdlpStatus } from "../../shared/contracts/media-tools.ts";
import { errorMessage } from "../media/error.ts";
import { createManagedTools, type ManagedToolsOptions, type ToolPackage } from "./managed.ts";
import { selectPackage, type ToolCatalog } from "./targets.ts";

export interface YtdlpConfig {
  dataDirectory: string;
  ytdlpPath?: string | undefined;
}

export const pinnedYtdlpVersion = "2026.12.12";

function ytdlpRelease(
  system: string,
  asset: string,
  download: { filename: string; bytes: number; sha256: string },
): ToolPackage {
  return {
    id: `ytdlp-${pinnedYtdlpVersion}-${system}`,
    provider: "yt-dlp",
    license: "GPL v3+",
    sourceUrl: `https://github.com/yt-dlp/yt-dlp/releases/tag/${pinnedYtdlpVersion}`,
    version: pinnedYtdlpVersion,
    artifacts: [
      {
        kind: "file",
        url: `https://github.com/yt-dlp/yt-dlp/releases/download/${pinnedYtdlpVersion}/${asset}`,
        ...download,
      },
    ],
  };
}

const macosRelease = ytdlpRelease("macos", "yt-dlp_macos", {
  filename: "yt-dlp",
  bytes: 37929376,
  sha256: "1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619",
});

export const ytdlpCatalog: ToolCatalog = {
  "win32-x64": ytdlpRelease("win32-x64", "yt-dlp.exe", {
    filename: "yt-dlp.exe",
    bytes: 23676803,
    sha256: "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6",
  }),
  "linux-x64": {
    ...ytdlpRelease("linux-x64", "yt-dlp_linux", {
      filename: "yt-dlp",
      bytes: 41443808,
      sha256: "57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a",
    }),
    glibc: [2, 17],
  },
  "darwin-arm64": macosRelease,
  "darwin-x64": macosRelease,
};

export function createYtdlp(
  config: YtdlpConfig,
  { build = selectPackage(ytdlpCatalog), ...options }: Partial<ManagedToolsOptions> = {},
) {
  return createManagedTools(
    {
      name: "yt-dlp",
      directory: "yt-dlp",
      manualSetup: errorMessage("manualDownloader"),
      status: YtdlpStatus,
      executables: {
        ytdlp: {
          label: "yt-dlp",
          filename: "yt-dlp",
          setting: "YTDLP_PATH",
          configuredPath: config.ytdlpPath,
          versionArguments: ["--version"],
          readVersion: (output) => /^(\d{4}\.\d+\.\d+(?:\.\d+)?)\s*$/u.exec(output)?.[1],
        },
      },
    },
    config.dataDirectory,
    { build, ...options },
  );
}

export type Ytdlp = ReturnType<typeof createYtdlp>;
