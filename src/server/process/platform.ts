import { chmod } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { MediaError } from "../media/error.ts";

export const executableName = (name: string) =>
  process.platform === "win32" ? `${name}.exe` : name;

export async function makeExecutable(path: string) {
  if (process.platform !== "win32") await chmod(path, 0o700);
}

export function windowsSystemExecutable(filename: string) {
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !isAbsolute(systemRoot)) {
    throw new MediaError(
      "unavailable",
      "Windows SystemRoot is unavailable. Movo could not locate its system tools.",
    );
  }
  return join(systemRoot, "System32", filename);
}
