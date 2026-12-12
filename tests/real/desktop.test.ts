import { execFile } from "node:child_process";
import { cp, readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { executableName } from "../../src/server/process/platform.ts";
import { backend, backendDirectory, freePort } from "../helpers/backend.ts";

const runtime = process.env.MOVO_TEST_RUNTIME ?? "dist/desktop";

it.runIf(process.platform === "linux")(
  "keeps the musl binding out of the glibc AppImage",
  async () => {
    const bindings = await readdir(join(runtime, "node_modules/@koromix/koffi-linux-x64"));
    expect(bindings).not.toContain("musl_x64");
  },
);

it("runs the packaged server and native engines outside the checkout without model weights", async () => {
  const root = await backendDirectory("movo zażółć ");
  const bundle = join(root, "app");
  await cp(runtime, bundle, { recursive: true });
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
  await instance.ready;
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
}, 60000);
