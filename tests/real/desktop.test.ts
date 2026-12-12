import { execFile } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it, onTestFinished } from "vitest";
import { executableName } from "../../src/server/process/platform.ts";
import { backend, freePort } from "../helpers/backend.ts";

it("runs the packaged server and native engines outside the checkout without model weights", async () => {
  const root = await mkdtemp(join(tmpdir(), "movo zażółć "));
  onTestFinished(() => rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }));
  const bundle = join(root, "app");
  await cp(process.env.MOVO_TEST_RUNTIME ?? "dist/desktop", bundle, { recursive: true });
  const run = (args: string[]) =>
    promisify(execFile)(join(bundle, executableName("node")), args, {
      cwd: bundle,
      windowsHide: true,
      timeout: 30000,
      env: { ...process.env, PATH: "", NODE_PATH: "", HF_HUB_CACHE: join(root, "cache") },
    });
  const result = await run(["dist/server/server/validation-worker.js", "--probe"]);
  expect(result.stdout).toContain("MOVO_MODEL:");
  await run(["--check", "dist/server/server/worker.js"]);
  await run(["--check", "dist/server/server/encoder-worker.js"]);
  await run(["--input-type=module", "--eval", 'import "sherpa-onnx-node/addon.js";']);
  await run(["--input-type=module", "--eval", 'import "onnxruntime-node";']);
  const port = await freePort();
  const instance = backend(join(root, "library"), port, { desktop: true, bundle });
  try {
    await Promise.race([
      instance.ready,
      instance.finished.then(({ output }) => {
        throw new Error(output);
      }),
    ]);
    const url = `http://127.0.0.1:${port}`;
    const page = await fetch(url);
    expect(await page.text()).toContain("<title>movo</title>");
    const policy = page.headers.get("content-security-policy");
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain("unsafe-eval");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(
      (await fetch(url + "/api/media", { headers: { origin: "https://foreign.example" } })).status,
    ).toBe(403);
    expect(await (await fetch(url + "/api/health")).json()).toEqual({ status: "ok" });
    instance.child.stdin.end();
    expect(await instance.finished).toMatchObject({ code: 0 });
  } finally {
    if (instance.child.exitCode === null) instance.child.kill();
    await instance.finished;
  }
}, 60000);
