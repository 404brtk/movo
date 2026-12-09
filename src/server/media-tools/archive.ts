import { spawn } from "node:child_process";
import { open, stat } from "node:fs/promises";
import { join } from "node:path";
import { MediaError } from "../media/error.ts";
import { windowsSystemExecutable } from "../process/platform.ts";

export const tarExecutable = () =>
  process.platform === "win32" ? windowsSystemExecutable("tar.exe") : "tar";

export async function extractMembers(
  archive: string,
  members: Readonly<Record<string, string>>,
  directory: string,
  signal: AbortSignal,
) {
  for (const [filename, member] of Object.entries(members)) {
    const path = join(directory, filename);
    const output = await open(path, "wx");
    try {
      await new Promise<void>((resolve, reject) => {
        const child = spawn(tarExecutable(), ["-xOf", archive, member], {
          stdio: ["ignore", output.fd, "pipe"],
          windowsHide: true,
          timeout: 120000,
          signal,
        });
        let failure: Error | undefined;
        let diagnostic = "";
        child.once("error", (error) => {
          failure = error;
        });
        child.stderr?.on("data", (chunk: Buffer) => {
          if (diagnostic.length < 8192) diagnostic += chunk.toString("utf8");
        });
        child.once("close", (code) => {
          if (failure || code !== 0) {
            reject(
              new MediaError(
                "unavailable",
                "Could not unpack the download. Check that tar is available and supports this archive.",
                failure ?? new Error(diagnostic),
              ),
            );
          } else resolve();
        });
      });
    } finally {
      await output.close();
    }
    const file = await stat(path);
    if (!file.isFile() || file.size === 0 || file.size > 1024 * 1024 * 1024) {
      throw new MediaError("unavailable", "The downloaded archive contains an invalid file.");
    }
  }
}
