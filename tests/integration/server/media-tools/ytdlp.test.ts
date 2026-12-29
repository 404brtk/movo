import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { activeInstallationPhases } from "../../../../src/shared/contracts/media-tools.ts";
import type { ToolPackage } from "../../../../src/server/media-tools/managed.ts";
import { createYtdlp, type Ytdlp } from "../../../../src/server/media-tools/ytdlp.ts";
import { executableName } from "../../../../src/server/process/platform.ts";

const ytdlpFilename = executableName("yt-dlp");
const readVersion = async (path: string) => readFile(path, "utf8");

interface ReleaseConfig {
  ytdlpPath?: string;
  PATH?: string;
  version?: string;
  sha256?: string;
}

async function withRelease(
  executable: string,
  test: (context: {
    directory: string;
    create: (config?: ReleaseConfig) => Ytdlp;
    requests: () => number;
  }) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "movo-ytdlp-"));
  const instances: Ytdlp[] = [];
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    response.end(request.url === "/yt-dlp" ? executable : `${request.url?.slice(1)}\n`);
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Release fixture has no port");
    const release = (version: string | undefined, sha256?: string): ToolPackage => {
      const content = version ? `${version}\n` : executable;
      return {
        id: `ytdlp-${version ?? "fixture"}`,
        provider: "Local test server",
        license: "GPL v3",
        sourceUrl: `http://127.0.0.1:${address.port}`,
        version: version ?? "2026.10.26",
        artifacts: [
          {
            kind: "file",
            filename: ytdlpFilename,
            url: `http://127.0.0.1:${address.port}/${version ?? "yt-dlp"}`,
            bytes: Buffer.byteLength(content),
            sha256: sha256 ?? createHash("sha256").update(content).digest("hex"),
          },
        ],
      };
    };
    const create = ({ ytdlpPath, PATH = "", version, sha256 }: ReleaseConfig = {}) => {
      const ytdlp = createYtdlp(
        { dataDirectory: directory, ytdlpPath },
        { build: release(version, sha256), environment: { PATH }, run: readVersion },
      );
      instances.push(ytdlp);
      return ytdlp;
    };
    await test({ directory, create, requests: () => requests });
  } finally {
    for (const ytdlp of instances) await Effect.runPromise(ytdlp.close());
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}

async function finished(ytdlp: Ytdlp) {
  await expect
    .poll(
      async () =>
        activeInstallationPhases.includes(
          (await Effect.runPromise(ytdlp.status())).installation.phase,
        ),
      { timeout: 15000 },
    )
    .toBe(false);
  return Effect.runPromise(ytdlp.status());
}

describe("managed yt-dlp", () => {
  it("installs the verified executable, uses it without restarting and rediscovers it", async () => {
    await withRelease("2026.10.26\n", async ({ directory, create, requests }) => {
      const ytdlp = create();
      expect((await Effect.runPromise(ytdlp.status())).ytdlp).toEqual({ state: "missing" });
      await expect(Effect.runPromise(ytdlp.resolve("ytdlp"))).rejects.toThrow("YTDLP_PATH");
      await Effect.runPromise(ytdlp.install());
      const installed = await finished(ytdlp);
      expect(installed.installation.phase).toBe("complete");
      expect(installed.ytdlp).toEqual({ state: "ready", source: "managed", version: "2026.10.26" });
      const path = await Effect.runPromise(ytdlp.resolve("ytdlp"));
      expect(await readdir(join(path, ".."))).toEqual([ytdlpFilename]);
      await expect(access(path, constants.X_OK)).resolves.toBeUndefined();
      await expect
        .poll(() => readdir(join(directory, "tools", "yt-dlp")))
        .not.toContain(".installing");
      const reopened = create();
      expect(await Effect.runPromise(reopened.resolve("ytdlp"))).toBe(path);
      await Effect.runPromise(reopened.install());
      expect(requests()).toBe(1);
    });
  });

  it("installs over a system copy and falls back to it after removing only the managed copy", async () => {
    await withRelease("2026.10.26\n", async ({ directory, create, requests }) => {
      const system = join(directory, "system");
      await mkdir(system);
      const systemCopy = join(system, ytdlpFilename);
      await writeFile(systemCopy, "2026.11.30\n");
      const ytdlp = create({ PATH: system });
      const beforeInstall = await Effect.runPromise(ytdlp.status());
      expect(beforeInstall).toMatchObject({
        ytdlp: { state: "ready", source: "system", version: "2026.11.30" },
        managed: { installed: false, action: "install" },
      });
      expect(requests()).toBe(0);

      await Effect.runPromise(ytdlp.install());
      await expect(Effect.runPromise(ytdlp.remove())).rejects.toThrow("download finishes");
      expect(await finished(ytdlp)).toMatchObject({
        ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
        managed: { installed: true, action: null },
      });
      const usedByJob = await Effect.runPromise(ytdlp.resolve("ytdlp"));

      expect(await Effect.runPromise(ytdlp.remove())).toEqual(beforeInstall);
      expect(await Effect.runPromise(ytdlp.resolve("ytdlp"))).toBe(systemCopy);
      expect(await readFile(systemCopy, "utf8")).toBe("2026.11.30\n");
      expect(await readFile(usedByJob, "utf8")).toBe("2026.10.26\n");

      await Effect.runPromise(create().removeObsolete());
      expect(await readdir(join(directory, "tools", "yt-dlp"))).toEqual([]);
    });
  });

  it("updates an older managed copy, keeps it when the update fails and cleans it up at the next start", async () => {
    await withRelease("", async ({ directory, create }) => {
      const root = join(directory, "tools", "yt-dlp");
      const pointer = join(root, "active.json");
      const original = create({ version: "2026.12.06" });
      await Effect.runPromise(original.install());
      await finished(original);
      const olderPath = await Effect.runPromise(original.resolve("ytdlp"));
      const { directory: olderDirectory } = JSON.parse(await readFile(pointer, "utf8"));
      await writeFile(pointer, JSON.stringify({ directory: olderDirectory }));
      expect((await Effect.runPromise(original.status())).managed.action).toBeNull();

      const failing = create({ version: "2026.12.12", sha256: "0".repeat(64) });
      expect((await Effect.runPromise(failing.status())).managed.action).toBe("update");
      await Effect.runPromise(failing.install());
      expect(await finished(failing)).toMatchObject({
        ytdlp: { state: "ready", source: "managed", version: "2026.12.06" },
        managed: { action: "update" },
        installation: { phase: "failed", error: expect.stringContaining("integrity check") },
      });
      expect(await Effect.runPromise(failing.resolve("ytdlp"))).toBe(olderPath);

      const updated = create({ version: "2026.12.12" });
      await Effect.runPromise(updated.install());
      expect((await finished(updated)).ytdlp).toMatchObject({ version: "2026.12.12" });
      expect(await readFile(olderPath, "utf8")).toBe("2026.12.06\n");
      expect((await Effect.runPromise(original.status())).managed.action).toBeNull();

      const { directory: activeDirectory } = JSON.parse(await readFile(pointer, "utf8"));
      await mkdir(join(root, ".installing"));
      await mkdir(join(root, "personal-notes"));
      await Effect.runPromise(create({ version: "2026.12.12" }).removeObsolete());
      expect(new Set(await readdir(root))).toEqual(
        new Set(["active.json", "personal-notes", activeDirectory]),
      );
    });
  });

  it("keeps every installation at startup when the active one cannot be identified", async () => {
    await withRelease("2026.10.26\n", async ({ directory, create }) => {
      const root = join(directory, "tools", "yt-dlp");
      const ytdlp = create();
      await Effect.runPromise(ytdlp.install());
      await finished(ytdlp);
      await writeFile(join(root, "active.json"), "{");
      const before = await readdir(root);
      const reopened = create();
      await Effect.runPromise(reopened.removeObsolete());
      expect(await readdir(root)).toEqual(before);
      expect((await Effect.runPromise(reopened.status())).managed).toEqual({
        installed: true,
        action: "repair",
      });
    });
  });

  it("reports a broken YTDLP_PATH instead of falling back or downloading", async () => {
    await withRelease("2026.10.26\n", async ({ directory, create, requests }) => {
      const configured = join(directory, "configured-yt-dlp");
      await writeFile(configured, "not a version\n");
      const system = join(directory, "system");
      await mkdir(system);
      await writeFile(join(system, ytdlpFilename), "2026.10.21\n");
      const ytdlp = create({ ytdlpPath: configured, PATH: system });
      expect((await Effect.runPromise(ytdlp.status())).ytdlp).toMatchObject({
        state: "broken",
        source: "configured",
        message: "yt-dlp could not run. Correct or remove YTDLP_PATH and restart Movo.",
      });
      await expect(Effect.runPromise(ytdlp.resolve("ytdlp"))).rejects.toThrow("YTDLP_PATH");
      await expect(Effect.runPromise(ytdlp.install())).rejects.toThrow("YTDLP_PATH");
      expect(requests()).toBe(0);
    });
  });

  it("does not activate a download that is not a working yt-dlp", async () => {
    await withRelease("ffmpeg version 9.0.2\n", async ({ directory, create }) => {
      const ytdlp = create();
      await Effect.runPromise(ytdlp.install());
      const failed = await finished(ytdlp);
      expect(failed.installation.error).toContain("could not run");
      expect(failed.ytdlp).toEqual({ state: "missing" });
      expect(await readdir(join(directory, "tools", "yt-dlp"))).toEqual([]);
    });
  });
});
