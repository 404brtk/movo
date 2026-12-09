import { glibcVersion } from "./glibc.ts";
import type { ToolPackage } from "./managed.ts";

export const toolTargets = ["win32-x64", "linux-x64", "darwin-arm64", "darwin-x64"] as const;
export type ToolTarget = (typeof toolTargets)[number];
export type ToolCatalog = Partial<Record<ToolTarget, ToolPackage>>;

interface ToolHost {
  platform: string;
  arch: string;
  glibc: readonly [number, number] | null;
}

const currentHost: ToolHost = {
  platform: process.platform,
  arch: process.arch,
  glibc: glibcVersion(),
};

export function selectPackage(catalog: ToolCatalog, host = currentHost) {
  const target = toolTargets.find((candidate) => candidate === `${host.platform}-${host.arch}`);
  const selected = target ? catalog[target] : undefined;
  if (!selected?.glibc) return selected ?? null;
  const [requiredMajor, requiredMinor] = selected.glibc;
  if (!host.glibc) return null;
  const [major, minor] = host.glibc;
  return major > requiredMajor || (major === requiredMajor && minor >= requiredMinor)
    ? selected
    : null;
}
