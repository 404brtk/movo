import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer, type RequestListener } from "node:http";
import {
  chmod,
  copyFile,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { Effect, Schema } from "effect";
import { describe, expect, it, vi } from "vitest";
import {
  activeInstallationPhases,
  MediaToolsStatus,
} from "../../../../src/shared/contracts/media-tools.ts";
import { tarExecutable } from "../../../../src/server/media-tools/archive.ts";
import type { ToolArtifact, ToolPackage } from "../../../../src/server/media-tools/managed.ts";
import { createMediaTools, type MediaTools } from "../../../../src/server/media-tools/tools.ts";
import { executableName } from "../../../../src/server/process/platform.ts";

const execute = promisify(execFile);
const ffmpeg = executableName("ffmpeg");
const ffprobe = executableName("ffprobe");
const readVersion = async (path: string) => readFile(path, "utf8");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function packTar(directory: string, name: string, files: Record<string, string>) {
  const root = join(directory, name);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), content);
  }
  const archivePath = join(directory, `${name}.tar`);
  await execute(tarExecutable(), ["-cf", archivePath, "-C", directory, name]);
  return readFile(archivePath);
}

async function withInstallation(
  test: (context: {
    directory: string;
    build: ToolPackage;
    archive: ToolArtifact;
    origin: string;
    create: (build?: ToolPackage) => MediaTools;
    requests: () => number;
    response: (handler: RequestListener) => void;
  }) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "movo-tools-"));
  const instances: MediaTools[] = [];
  let requests = 0;
  let archive: Buffer;
  let respond: RequestListener | undefined;
  const server = createServer((request, response) => {
    requests++;
    if (typeof respond === "function") respond(request, response);
    else response.end(archive);
  });
  try {
    archive = await packTar(directory, "fixture-tools", {
      [`bin/${ffprobe}`]: "ffprobe version 9.0.2\n",
      [`bin/${ffmpeg}`]: "ffmpeg version 9.0.2\n",
      LICENSE: "Generated test fixture, no executable code.\n",
      "unrelated.txt": "This must not be extracted.\n",
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Download fixture has no port");
    const origin = `http://127.0.0.1:${address.port}`;
    const archiveArtifact: ToolArtifact = {
      kind: "archive",
      url: `${origin}/download`,
      sha256: sha256(archive),
      bytes: archive.length,
      members: {
        [ffprobe]: `fixture-tools/bin/${ffprobe}`,
        [ffmpeg]: `fixture-tools/bin/${ffmpeg}`,
        LICENSE: "fixture-tools/LICENSE",
      },
    };
    const build: ToolPackage = {
      id: "fixture-9.0.2-linux",
      provider: "Local test server",
      license: "GPL v3",
      sourceUrl: origin,
      version: "9.0.2",
      artifacts: [archiveArtifact],
    };
    const create = (selected = build) => {
      const tools = createMediaTools(
        { dataDirectory: directory },
        { build: selected, environment: { PATH: "" }, run: readVersion },
      );
      instances.push(tools);
      return tools;
    };
    await test({
      directory,
      build,
      archive: archiveArtifact,
      origin,
      create,
      requests: () => requests,
      response: (handler) => {
        respond = handler;
      },
    });
  } finally {
    for (const tools of instances) await Effect.runPromise(tools.close());
    if (server.listening) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

async function finished(tools: MediaTools) {
  await expect
    .poll(
      async () => {
        const status = await Effect.runPromise(tools.status());
        return activeInstallationPhases.includes(status.installation.phase);
      },
      { timeout: 15000 },
    )
    .toBe(false);
  return Effect.runPromise(tools.status());
}

describe("media tools", () => {
  it("uses native Windows tar when PATH is shadowed and reports an incompatible PATH tar elsewhere", async () => {
    await withInstallation(async ({ directory, create }) => {
      const shadow = join(directory, "shadow");
      await mkdir(shadow);
      const executable = join(shadow, executableName("tar"));
      if (process.platform === "win32") await copyFile(process.execPath, executable);
      else {
        await writeFile(executable, "#!/bin/sh\nexit 1\n");
        await chmod(executable, 0o700);
      }
      vi.stubEnv("PATH", `${shadow}${delimiter}${process.env.PATH ?? ""}`);
      try {
        const tools = create();
        await Effect.runPromise(tools.install());
        const status = await finished(tools);
        expect(status.installation.phase).toBe(
          process.platform === "win32" ? "complete" : "failed",
        );
        expect(status.installation.error ?? "").toMatch(
          process.platform === "win32" ? /^$/u : /needs tar/u,
        );
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });
  it("finds working system executables without downloading anything", async () => {
    const directory = await mkdtemp(join(tmpdir(), "movo-tools-system-"));
    const tools = createMediaTools({ dataDirectory: directory }, { build: null });
    try {
      const status = Schema.decodeUnknownSync(MediaToolsStatus)(
        await Effect.runPromise(tools.status()),
      );
      expect(status.ffprobe).toMatchObject({ state: "ready", source: "system" });
      expect(status.ffmpeg).toMatchObject({ state: "ready", source: "system" });
      expect(status.download).toBeNull();
      expect(isAbsolute(await Effect.runPromise(tools.resolve("ffprobe")))).toBe(true);
      expect(await readdir(directory)).toEqual([]);
    } finally {
      await Effect.runPromise(tools.close());
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("prefers a complete working pair on PATH and never combines separate installations", async ({
    signal,
  }) => {
    const directory = await mkdtemp(join(tmpdir(), "movo-tools-path-"));
    const probeOutput = "ffprobe version 9.0.2\n";
    const converterOutput = "ffmpeg version 9.0.2\n";
    const folder = async (name: string, files: Record<string, string>) => {
      const path = join(directory, name);
      await mkdir(path);
      for (const [filename, content] of Object.entries(files))
        await writeFile(join(path, filename), content);
      return path;
    };
    const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect, { signal });
    try {
      const converterOnly = await folder("converter-only", { [ffmpeg]: converterOutput });
      const broken = await folder("broken", { [ffprobe]: probeOutput, [ffmpeg]: "damaged" });
      const probeOnly = await folder("probe-only", { [ffprobe]: probeOutput });
      const complete = await folder("complete", {
        [ffprobe]: probeOutput,
        [ffmpeg]: converterOutput,
      });
      const discover = (paths: string[], ffprobePath?: string) =>
        createMediaTools(
          { dataDirectory: directory, ffprobePath },
          { build: null, environment: { PATH: paths.join(delimiter) }, run: readVersion },
        );
      const ready = { state: "ready", source: "system", version: "9.0.2" };
      const paired = discover([converterOnly, broken, probeOnly, complete]);
      expect(await run(paired.resolve("ffprobe"))).toBe(join(complete, ffprobe));
      expect(await run(paired.resolve("ffmpeg"))).toBe(join(complete, ffmpeg));

      const separate = discover([converterOnly, probeOnly]);
      expect(await run(separate.status())).toMatchObject({
        ffprobe: ready,
        ffmpeg: { state: "missing" },
        usableSeparately: true,
      });
      expect(await run(separate.resolve("ffprobe"))).toBe(join(probeOnly, ffprobe));
      expect(await run(separate.resolve("ffmpeg"))).toBe(join(converterOnly, ffmpeg));
      await expect(run(separate.resolveTogether("ffmpeg", "ffprobe"))).rejects.toThrow(
        "FFMPEG_PATH",
      );

      expect(await run(discover([probeOnly]).status())).toMatchObject({
        ffprobe: ready,
        usableSeparately: false,
      });

      expect(await run(discover([converterOnly], join(probeOnly, ffprobe)).status())).toMatchObject(
        { ffprobe: { ...ready, source: "configured" }, ffmpeg: ready },
      );

      await writeFile(join(broken, ffprobe), "damaged");
      expect(await run(discover([broken]).status())).toMatchObject({
        ffprobe: { state: "broken", source: "system" },
        ffmpeg: { state: "broken", source: "system" },
      });
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  });

  it("surfaces a broken explicit path instead of falling back to PATH", async () => {
    const tools = createMediaTools({
      dataDirectory: tmpdir(),
      ffprobePath: join(tmpdir(), "missing-movo-ffprobe"),
    });
    const status = await Effect.runPromise(tools.status());
    expect(status.ffprobe).toMatchObject({ state: "broken", source: "configured" });
    await expect(Effect.runPromise(tools.resolve("ffprobe"))).rejects.toThrow("FFPROBE_PATH");
    await expect(Effect.runPromise(tools.install())).rejects.toThrow("FFPROBE_PATH");
    await Effect.runPromise(tools.close());
  });

  it("reports unsupported-platform setup without preventing startup", async () => {
    const tools = createMediaTools(
      { dataDirectory: tmpdir() },
      { build: null, environment: { PATH: "" } },
    );
    expect((await Effect.runPromise(tools.status())).ffprobe).toEqual({ state: "missing" });
    await expect(Effect.runPromise(tools.install())).rejects.toThrow(
      "unavailable on this platform",
    );
    await Effect.runPromise(tools.close());
  });

  it("downloads once, extracts only selected files and discovers the installed tools after restart", async () => {
    await withInstallation(async ({ directory, create, requests }) => {
      const tools = create();
      expect((await Effect.runPromise(tools.status())).ffprobe).toEqual({ state: "missing" });
      expect(requests()).toBe(0);
      await Promise.all([Effect.runPromise(tools.install()), Effect.runPromise(tools.install())]);
      expect((await finished(tools)).installation.phase).toBe("complete");
      expect(requests()).toBe(1);
      const path = await Effect.runPromise(tools.resolve("ffprobe"));
      expect(await readFile(path, "utf8")).toBe("ffprobe version 9.0.2\n");
      const reopened = create();
      expect((await Effect.runPromise(reopened.status())).ffprobe).toMatchObject({
        state: "ready",
        source: "managed",
        version: "9.0.2",
      });
      expect(await Effect.runPromise(reopened.resolve("ffprobe"))).toBe(path);
      expect(new Set(await readdir(join(path, "..")))).toEqual(
        new Set(["LICENSE", ffmpeg, ffprobe]),
      );
      await expect
        .poll(() => readdir(join(directory, "tools", "ffmpeg")))
        .not.toContain(".installing");
      await Effect.runPromise(reopened.install());
      expect(requests()).toBe(1);
    });
  });

  it("installs a package split across several downloads and reports their combined progress", async () => {
    await withInstallation(async ({ directory, build, origin, create, response, requests }) => {
      const files = new Map([
        [
          "/ffmpeg.tar",
          await packTar(directory, "ffmpeg-only", { [ffmpeg]: "ffmpeg version 9.1\n" }),
        ],
        [
          "/ffprobe.tar",
          await packTar(directory, "ffprobe-only", { [ffprobe]: "ffprobe version 9.1\n" }),
        ],
        ["/LICENSE", Buffer.from("Generated license fixture.\n")],
      ]);
      response((request, reply) => {
        const file = files.get(request.url ?? "");
        if (file) reply.end(file);
        else reply.writeHead(404).end();
      });
      const artifact = (path: string) => {
        const bytes = files.get(path);
        if (!bytes) throw new Error(`Missing fixture ${path}`);
        return { url: `${origin}${path}`, bytes: bytes.length, sha256: sha256(bytes) };
      };
      const tools = create({
        ...build,
        version: "9.1",
        artifacts: [
          {
            kind: "archive",
            members: { [ffmpeg]: `ffmpeg-only/${ffmpeg}` },
            ...artifact("/ffmpeg.tar"),
          },
          {
            kind: "archive",
            members: { [ffprobe]: `ffprobe-only/${ffprobe}` },
            ...artifact("/ffprobe.tar"),
          },
          { kind: "file", filename: "LICENSE", ...artifact("/LICENSE") },
        ],
      });
      const combinedBytes = [...files.values()].reduce((total, file) => total + file.length, 0);
      expect((await Effect.runPromise(tools.status())).download?.bytes).toBe(combinedBytes);
      await Effect.runPromise(tools.install());
      const installed = await finished(tools);
      expect(installed.installation).toMatchObject({
        phase: "complete",
        downloadedBytes: combinedBytes,
      });
      expect(installed.ffmpeg).toEqual({ state: "ready", source: "managed", version: "9.1" });
      expect(installed.ffprobe).toEqual({ state: "ready", source: "managed", version: "9.1" });
      expect(requests()).toBe(3);
      const path = await Effect.runPromise(tools.resolve("ffmpeg"));
      expect(new Set(await readdir(join(path, "..")))).toEqual(
        new Set(["LICENSE", ffmpeg, ffprobe]),
      );
      expect(await readFile(join(path, "..", "LICENSE"), "utf8")).toBe(
        "Generated license fixture.\n",
      );
    });
  });

  it("keeps FFprobe usable without FFmpeg and preserves that copy after a failed repair", async () => {
    await withInstallation(async ({ create, build, archive, directory }) => {
      const tools = create();
      await Effect.runPromise(tools.install());
      await finished(tools);
      const probe = await Effect.runPromise(tools.resolve("ffprobe"));
      await rm(await Effect.runPromise(tools.resolve("ffmpeg")));
      const repair = create({ ...build, artifacts: [{ ...archive, sha256: "0".repeat(64) }] });
      const before = await Effect.runPromise(repair.status());
      expect(before.ffprobe.state).toBe("ready");
      expect(before.ffmpeg.state).toBe("broken");
      await Effect.runPromise(repair.install());
      const result = await finished(repair);
      expect(result.installation.phase).toBe("failed");
      expect(result.installation.error).toContain("integrity check");
      expect(await Effect.runPromise(repair.resolve("ffprobe"))).toBe(probe);
      expect(await readFile(probe, "utf8")).toBe("ffprobe version 9.0.2\n");
      expect(await readdir(join(directory, "tools", "ffmpeg"))).not.toContain(".installing");
    });
  });

  it("does not activate an executable with invalid version output", async () => {
    await withInstallation(async ({ directory, build }) => {
      const tools = createMediaTools(
        { dataDirectory: directory },
        { build, environment: { PATH: "" }, run: async () => "not ffmpeg" },
      );
      try {
        await Effect.runPromise(tools.install());
        expect((await finished(tools)).installation.error).toContain("could not run");
        expect(await readdir(join(directory, "tools", "ffmpeg"))).toEqual([]);
      } finally {
        await Effect.runPromise(tools.close());
      }
    });
  });

  it.each(["too short", "too large"])(
    "rejects a download that is %s and allows retry",
    async (kind) => {
      await withInstallation(async ({ create, build, archive, requests }) => {
        const broken = create({
          ...build,
          artifacts: [{ ...archive, bytes: archive.bytes + (kind === "too short" ? 1 : -1) }],
        });
        await Effect.runPromise(broken.install());
        expect((await finished(broken)).installation.phase).toBe("failed");
        const retry = create();
        await Effect.runPromise(retry.install());
        expect((await finished(retry)).installation.phase).toBe("complete");
        expect(requests()).toBe(2);
      });
    },
  );

  it("cleans up failed HTTP downloads and reports the failure", async () => {
    await withInstallation(async ({ create, response, directory }) => {
      response((_request, reply) => {
        reply.writeHead(503);
        reply.end("unavailable");
      });
      const tools = create();
      await Effect.runPromise(tools.install());
      expect((await finished(tools)).installation.error).toContain("HTTP 503");
      expect(await readdir(join(directory, "tools", "ffmpeg"))).toEqual([]);
    });
  });

  it("rejects a corrupt archive even when its download hash is correct", async () => {
    await withInstallation(async ({ create, response, build, archive, directory }) => {
      const corrupt = Buffer.from("This is not a media tools archive.");
      response((_request, reply) => {
        reply.end(corrupt);
      });
      const tools = create({
        ...build,
        artifacts: [{ ...archive, bytes: corrupt.length, sha256: sha256(corrupt) }],
      });
      await Effect.runPromise(tools.install());
      expect((await finished(tools)).installation.error).toContain("Could not unpack");
      expect(await readdir(join(directory, "tools", "ffmpeg"))).toEqual([]);
    });
  });

  it("replaces abandoned installation staging without activating its partial files", async () => {
    await withInstallation(async ({ create, directory }) => {
      const root = join(directory, "tools", "ffmpeg");
      await mkdir(join(root, ".installing"), { recursive: true });
      await writeFile(join(root, ".installing", "interrupted-download"), "partial bytes");
      const tools = create();
      await Effect.runPromise(tools.install());
      expect((await finished(tools)).installation.phase).toBe("complete");
      await expect.poll(() => readdir(root)).not.toContain(".installing");
    });
  });

  it("cancels an in-progress download on shutdown and removes its partial files", async () => {
    await withInstallation(async ({ create, response, requests, directory }) => {
      response((_request, reply) => {
        reply.writeHead(200);
        reply.write("partial");
      });
      const tools = create();
      await Effect.runPromise(tools.install());
      await expect.poll(requests).toBe(1);
      await Effect.runPromise(tools.close());
      expect((await Effect.runPromise(tools.status())).installation.phase).toBe("failed");
      expect(await readdir(join(directory, "tools", "ffmpeg"))).toEqual([]);
    });
  });

  it("rejects an active installation pointer escaping its managed directory", async () => {
    await withInstallation(async ({ create, directory }) => {
      const root = join(directory, "tools", "ffmpeg");
      await mkdir(root, { recursive: true });
      await writeFile(join(root, "active.json"), JSON.stringify({ directory: "../elsewhere" }));
      const tools = create();
      expect((await Effect.runPromise(tools.status())).ffprobe).toMatchObject({
        state: "broken",
        source: "managed",
      });
      await Effect.runPromise(tools.install());
      expect((await finished(tools)).ffprobe.state).toBe("ready");
    });
  });

  it("reconciles stale installation state when tools appear manually or disappear after install", async () => {
    await withInstallation(async ({ directory, build, response }) => {
      const pathDir = join(directory, "manual-bin");
      await mkdir(pathDir, { recursive: true });
      response((_request, reply) => {
        reply.writeHead(503);
        reply.end("unavailable");
      });
      const failed = createMediaTools(
        { dataDirectory: directory },
        { build, environment: { PATH: pathDir }, run: readVersion },
      );
      try {
        await Effect.runPromise(failed.install());
        const failedStatus = await finished(failed);
        expect(failedStatus.installation.phase).toBe("failed");
        expect(failedStatus.installation.error).toContain("HTTP 503");

        await writeFile(join(pathDir, ffprobe), "ffprobe version 9.0.2\n");
        await writeFile(join(pathDir, ffmpeg), "ffmpeg version 9.0.2\n");
        const recovered = await Effect.runPromise(failed.status());
        expect(recovered.ffprobe.state).toBe("ready");
        expect(recovered.ffmpeg.state).toBe("ready");
        expect(recovered.installation).toEqual({ phase: "idle", downloadedBytes: 0, error: null });
      } finally {
        await Effect.runPromise(failed.close());
      }
    });

    await withInstallation(async ({ create }) => {
      const tools = create();
      await Effect.runPromise(tools.install());
      expect((await finished(tools)).installation.phase).toBe("complete");
      await rm(await Effect.runPromise(tools.resolve("ffmpeg")));
      await expect
        .poll(() => Effect.runPromise(tools.status()))
        .toMatchObject({
          ffmpeg: { state: "broken" },
          installation: { phase: "idle", downloadedBytes: 0, error: null },
        });
    });
  });
});
