import type { ToolArtifact, ToolPackage } from "./managed.ts";
import type { ToolCatalog } from "./targets.ts";

const gplLicense: ToolArtifact = {
  kind: "file",
  filename: "LICENSE",
  url: "https://raw.githubusercontent.com/FFmpeg/FFmpeg/74e4393595cf2b5857f0da925c4e0dd74ea306e5/COPYING.GPLv3",
  bytes: 35147,
  sha256: "8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903",
};

function riedlRelease(
  arch: "arm64" | "amd64",
  build: string,
  ffmpeg: { bytes: number; sha256: string },
  ffprobe: { bytes: number; sha256: string },
): ToolPackage {
  const release = `macos/${arch}/${build}`;
  return {
    id: `riedl-9.1-darwin-${arch}`,
    provider: "Martin Riedl",
    license: "GPL v3",
    sourceUrl: `https://ffmpeg.martin-riedl.de/info/detail/${release}`,
    version: "9.1",
    artifacts: [
      {
        kind: "archive",
        url: `https://ffmpeg.martin-riedl.de/download/${release}/ffmpeg.zip`,
        members: { ffmpeg: "ffmpeg" },
        ...ffmpeg,
      },
      {
        kind: "archive",
        url: `https://ffmpeg.martin-riedl.de/download/${release}/ffprobe.zip`,
        members: { ffprobe: "ffprobe" },
        ...ffprobe,
      },
      gplLicense,
    ],
  };
}

export const mediaToolsCatalog: ToolCatalog = {
  "win32-x64": {
    id: "gyan-9.1-win32-x64",
    provider: "Gyan",
    license: "GPL v3",
    sourceUrl: "https://github.com/GyanD/codexffmpeg/releases/tag/9.1",
    version: "9.1",
    artifacts: [
      {
        kind: "archive",
        url: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip",
        bytes: 119467219,
        sha256: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd",
        members: {
          "ffmpeg.exe": "ffmpeg-9.1-essentials_build/bin/ffmpeg.exe",
          "ffprobe.exe": "ffmpeg-9.1-essentials_build/bin/ffprobe.exe",
          LICENSE: "ffmpeg-9.1-essentials_build/LICENSE",
        },
      },
    ],
  },
  "linux-x64": {
    id: "btbn-9.1-7-linux-x64",
    provider: "BtbN",
    license: "LGPL",
    sourceUrl: "https://github.com/BtbN/FFmpeg-Builds/releases/tag/autobuild-2026-11-30-12-45",
    version: "9.1-7",
    glibc: [2, 28],
    artifacts: [
      {
        kind: "archive",
        url: "https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/ffmpeg-n9.1-7-gb19b76de55-linux64-lgpl-9.1.tar.xz",
        bytes: 58722972,
        sha256: "bf268ec74d429d326b1aabcce78012d463f383ada0a2d1c438f9343a753cb1d6",
        members: {
          ffmpeg: "ffmpeg-n9.1-7-gb19b76de55-linux64-lgpl-9.1/bin/ffmpeg",
          ffprobe: "ffmpeg-n9.1-7-gb19b76de55-linux64-lgpl-9.1/bin/ffprobe",
          LICENSE: "ffmpeg-n9.1-7-gb19b76de55-linux64-lgpl-9.1/LICENSE.txt",
        },
      },
    ],
  },
  "darwin-arm64": riedlRelease(
    "arm64",
    "1795207104_9.1",
    {
      bytes: 28623086,
      sha256: "1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1",
    },
    {
      bytes: 28541295,
      sha256: "6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd",
    },
  ),
  "darwin-x64": riedlRelease(
    "amd64",
    "1795212433_9.1",
    {
      bytes: 34064287,
      sha256: "35b3d82cccc2c1d644d49d15f5e57eb913a08ef68f798042c90eecec62c51f1e",
    },
    {
      bytes: 33959464,
      sha256: "41ca7b7cba7992e33f1da3f1bf54db8ec103a4d387b1bfac3162062e8b1074ad",
    },
  ),
};
