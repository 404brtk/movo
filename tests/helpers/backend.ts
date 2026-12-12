import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { executableName } from "../../src/server/process/platform.ts";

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
  const ready = new Promise<void>((resolve) => {
    child.stdout.on("data", (chunk: Buffer) => {
      stdout = (stdout + chunk.toString()).slice(-8192);
      if (stdout.includes(desktop ? `MOVO_READY ${port}\n` : "Local service listening")) resolve();
    });
  });
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-8192);
  });
  const finished = new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, output: stdout + stderr }));
  });
  return { child, ready, finished };
}
