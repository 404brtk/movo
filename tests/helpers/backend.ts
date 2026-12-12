import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { onTestFinished } from "vitest";
import { executableName } from "../../src/server/process/platform.ts";

export async function backendDirectory(prefix: string) {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  onTestFinished(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
  );
  return directory;
}

export async function freePort() {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  if (!address || typeof address === "string") throw new Error("Missing test port.");
  return address.port;
}

export function backend(
  directory: string,
  port: number,
  options: { desktop?: boolean; bundle?: string; systemTools?: boolean } = {},
) {
  const { desktop, bundle } = options;
  const child = spawn(
    bundle ? join(bundle, executableName("node")) : process.execPath,
    [
      bundle
        ? "dist/server/server/main.js"
        : fileURLToPath(new URL("../../src/server/main.ts", import.meta.url)),
      ...(desktop ? ["--desktop"] : []),
    ],
    {
      cwd: bundle,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: bundle ? "production" : "development",
        ...(bundle ? { NODE_PATH: "" } : {}),
        ...(bundle && !options.systemTools ? { PATH: "" } : {}),
        MOVO_DATA_DIR: directory,
        PORT: String(port),
        HF_HUB_CACHE: join(directory, "hf-cache"),
      },
    },
  );
  let stdout = "";
  let stderr = "";
  const listening = new Promise<void>((resolve) => {
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout = (stdout + chunk).slice(-8192);
      if (stdout.includes(desktop ? `MOVO_READY ${port}\n` : "Local service listening")) resolve();
    });
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-8192);
  });
  const finished = new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, output: stdout + stderr }));
  });
  const ready = Promise.race([
    listening,
    finished.then(({ output }) => {
      throw new Error(output || "The backend stopped before startup.");
    }),
  ]);
  onTestFinished(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    await finished;
  });
  return { child, ready, finished };
}
