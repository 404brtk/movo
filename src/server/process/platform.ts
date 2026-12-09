import { chmod } from "node:fs/promises";
import { win32 } from "node:path";
import { MediaError } from "../media/error.ts";

export const executableName = (name: string) =>
  process.platform === "win32" ? `${name}.exe` : name;

export async function makeExecutable(path: string) {
  if (process.platform !== "win32") await chmod(path, 0o700);
}

export function windowsSystemDirectory(environment: NodeJS.ProcessEnv = process.env) {
  const systemRoot = environment.SystemRoot;
  if (!systemRoot || !win32.isAbsolute(systemRoot)) {
    throw new MediaError(
      "unavailable",
      "Windows SystemRoot is unavailable. Start Movo from a standard Windows environment.",
    );
  }
  return win32.join(systemRoot, "System32");
}

export const windowsSystemExecutable = (filename: string) =>
  win32.join(windowsSystemDirectory(), filename);
