import { YtdlpStatus } from "../../shared/contracts/media-tools.ts";
import { errorMessage } from "../media/error.ts";
import { createManagedTools, type ManagedToolsOptions, type ToolPackage } from "./managed.ts";
import { selectPackage, type ToolCatalog } from "./targets.ts";

export interface YtdlpConfig {
  dataDirectory: string;
  ytdlpPath?: string | undefined;
}

export const pinnedYtdlpVersion = "2026.12.06";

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
  bytes: 37491008,
  sha256: "4cc85940e10e5d7f8705d1461dba87fda6d9f703fc3ea3de978349c4492c1417",
});

export const ytdlpCatalog: ToolCatalog = {
  "win32-x64": ytdlpRelease("win32-x64", "yt-dlp.exe", {
    filename: "yt-dlp.exe",
    bytes: 23634477,
    sha256: "ac8abef21e2c2a6a341cff7969b05497aad40390b22beb5ab1bd1cdcf8792df5",
  }),
  "linux-x64": {
    ...ytdlpRelease("linux-x64", "yt-dlp_linux", {
      filename: "yt-dlp",
      bytes: 41146552,
      sha256: "babeaad74de6d6457ea026b3934fff8de57e0d65a353d93895957af07c427046",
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
