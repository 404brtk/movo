import { describe, expect, it } from "vitest";
import type { ToolPackage } from "../../../../src/server/media-tools/managed.ts";
import { mediaToolsCatalog } from "../../../../src/server/media-tools/packages.ts";
import {
  selectPackage,
  toolTargets,
  type ToolCatalog,
} from "../../../../src/server/media-tools/targets.ts";
import { ytdlpCatalog } from "../../../../src/server/media-tools/ytdlp.ts";

const fixture = (id: string, glibc?: readonly [number, number]): ToolPackage => ({
  id,
  provider: "Fixture",
  license: "GPL v3",
  sourceUrl: "https://example.test",
  version: "1",
  ...(glibc ? { glibc } : {}),
  artifacts: [
    { kind: "file", filename: id, url: "https://example.test", bytes: 1, sha256: "0".repeat(64) },
  ],
});

const catalog: ToolCatalog = {
  "win32-x64": fixture("windows"),
  "linux-x64": fixture("linux", [2, 28]),
  "darwin-arm64": fixture("apple-silicon"),
  "darwin-x64": fixture("intel-mac"),
};

const outputs = (selected: ToolPackage) =>
  selected.artifacts.flatMap((artifact) =>
    artifact.kind === "file" ? [artifact.filename] : Object.keys(artifact.members),
  );

describe("tool package selection", () => {
  it.each([
    ["darwin", "arm64", "apple-silicon"],
    ["darwin", "x64", "intel-mac"],
    ["win32", "x64", "windows"],
    ["linux", "arm64", null],
    ["win32", "arm64", null],
    ["freebsd", "x64", null],
  ])("selects the %s %s package", (platform, arch, id) => {
    expect(selectPackage(catalog, { platform, arch, glibc: null })?.id ?? null).toBe(id);
  });

  it.each([
    [null, null],
    [[2, 27], null],
    [[2, 28], "linux"],
    [[3, 0], "linux"],
  ] as const)("requires the package glibc version, given %j", (glibc, id) => {
    expect(selectPackage(catalog, { platform: "linux", arch: "x64", glibc })?.id ?? null).toBe(id);
  });
});

describe.each([
  ["media tools", mediaToolsCatalog, ["ffmpeg", "ffprobe", "LICENSE"]],
  ["yt-dlp", ytdlpCatalog, ["yt-dlp"]],
] as const)("%s catalog", (_name, toolCatalog, files) => {
  it.each(toolTargets)("installs the expected files on %s", (target) => {
    const selected = toolCatalog[target];
    if (!selected) throw new Error(`No package for ${target}`);
    expect(selected.id).toMatch(/^[a-z]+-[\d.-]+-(?:win32|linux|darwin|macos)(?:-[a-z0-9]+)?$/u);
    expect(selected.id).toContain(`-${selected.version}-`);
    const executableSuffix = target.startsWith("win32") ? ".exe" : "";
    expect(new Set(outputs(selected))).toEqual(
      new Set(files.map((file) => (file === "LICENSE" ? file : `${file}${executableSuffix}`))),
    );
  });
});
