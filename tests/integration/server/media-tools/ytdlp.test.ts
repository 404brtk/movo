import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { constants } from "node:fs";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
        id: `ytdlp-${version ?? "2026.10.26"}-linux`,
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

async function finished(ytdlp: Ytdlp, signal?: AbortSignal) {
  await expect
    .poll(
      async () =>
        activeInstallationPhases.includes(
          (await Effect.runPromise(ytdlp.status())).installation.phase,
        ),
      { timeout: 15000 },
    )
    .toBe(false);
  return Effect.runPromise(ytdlp.status(), { signal });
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

  it("installs over a system copy and falls back to it after removing only the managed copy", async ({
    signal,
  }) => {
    const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect, { signal });
    await withRelease("2026.10.26\n", async ({ directory, create, requests }) => {
      const system = join(directory, "system");
      await mkdir(system);
      const systemCopy = join(system, ytdlpFilename);
      await writeFile(systemCopy, "2026.11.30\n");
      const ytdlp = create({ PATH: system });
      const beforeInstall = await run(ytdlp.status());
      expect(beforeInstall).toMatchObject({
        ytdlp: { state: "ready", source: "system", version: "2026.11.30" },
        managed: { installed: false, action: "install" },
      });
      expect(requests()).toBe(0);

      await run(ytdlp.install());
      await expect(run(ytdlp.remove())).rejects.toThrow("download finishes");
      expect(await finished(ytdlp, signal)).toMatchObject({
        ytdlp: { state: "ready", source: "managed", version: "2026.10.26" },
        managed: { installed: true, action: null },
      });
      const usedByJob = await run(ytdlp.resolve("ytdlp"));

      expect(await run(ytdlp.remove())).toEqual(beforeInstall);
      expect(await run(ytdlp.resolve("ytdlp"))).toBe(systemCopy);
      expect(await readFile(systemCopy, "utf8")).toBe("2026.11.30\n");
      expect(await readFile(usedByJob, "utf8")).toBe("2026.10.26\n");

      const configured = create({ ytdlpPath: usedByJob });
      await run(configured.removeObsolete());
      expect(await run(configured.resolve("ytdlp"))).toBe(usedByJob);

      const retiredDirectory = dirname(usedByJob);
      const nestedDirectory = join(retiredDirectory, "bin");
      await mkdir(nestedDirectory);
      const nestedCopy = join(nestedDirectory, ytdlpFilename);
      await writeFile(nestedCopy, "2026.10.26\n");
      const configuredNested = create({ ytdlpPath: nestedCopy });
      await run(configuredNested.removeObsolete());
      expect(await run(configuredNested.resolve("ytdlp"))).toBe(nestedCopy);

      const externalDirectory = join(directory, "shared-ytdlp");
      await mkdir(externalDirectory);
      const externalTarget = join(externalDirectory, ytdlpFilename);
      await writeFile(externalTarget, "2026.11.30\n");
      let linkedPath: string;
      if (process.platform === "win32") {
        const junction = join(retiredDirectory, "linked");
        await symlink(externalDirectory, junction, "junction");
        linkedPath = join(junction, ytdlpFilename);
      } else {
        linkedPath = join(retiredDirectory, "linked-ytdlp");
        await symlink(externalTarget, linkedPath);
      }
      const configuredLink = create({ ytdlpPath: linkedPath });
      await run(configuredLink.removeObsolete());
      expect(await run(configuredLink.resolve("ytdlp"))).toBe(linkedPath);

      let externalLink: string;
      if (process.platform === "win32") {
        const externalJunction = join(directory, "link-to-retired");
        await symlink(retiredDirectory, externalJunction, "junction");
        externalLink = join(externalJunction, ytdlpFilename);
      } else {
        externalLink = join(directory, "link-to-retired-ytdlp");
        await symlink(usedByJob, externalLink);
      }
      const configuredExternalLink = create({ ytdlpPath: externalLink });
      await run(configuredExternalLink.removeObsolete());
      expect(await run(configuredExternalLink.resolve("ytdlp"))).toBe(externalLink);

      await run(create().removeObsolete());
      expect(await readdir(join(directory, "tools", "yt-dlp"))).toEqual([]);
    });
  });

  it("updates an older managed copy, keeps it when the update fails and cleans it up at the next start", async ({
    signal,
  }) => {
    const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect, { signal });
    await withRelease("", async ({ directory, create }) => {
      const root = join(directory, "tools", "yt-dlp");
      const pointer = join(root, "active.json");
      const original = create({ version: "2026.12.06" });
      await run(original.install());
      await finished(original, signal);
      const olderPath = await run(original.resolve("ytdlp"));
      expect((await run(original.status())).managed.action).toBeNull();

      const failing = create({ version: "2026.12.12", sha256: "0".repeat(64) });
      expect((await run(failing.status())).managed.action).toBe("update");
      await run(failing.install());
      expect(await finished(failing, signal)).toMatchObject({
        ytdlp: { state: "ready", source: "managed", version: "2026.12.06" },
        managed: { action: "update" },
        installation: { phase: "failed", error: expect.stringContaining("integrity check") },
      });
      expect(await run(failing.resolve("ytdlp"))).toBe(olderPath);

      const updated = create({ version: "2026.12.12" });
      await run(updated.install());
      expect((await finished(updated, signal)).ytdlp).toMatchObject({ version: "2026.12.12" });
      expect(await readFile(olderPath, "utf8")).toBe("2026.12.06\n");
      expect((await run(original.status())).managed.action).toBeNull();

      const { directory: activeDirectory } = JSON.parse(await readFile(pointer, "utf8"));
      await mkdir(join(root, ".installing"));
      const unrelated = "personal-backup-7f1c1c58-2f0e-4a53-9f6c-6b1f0a7d2e11";
      await mkdir(join(root, unrelated));
      await run(create({ version: "2026.12.12" }).removeObsolete());
      expect(new Set(await readdir(root))).toEqual(
        new Set(["active.json", unrelated, activeDirectory]),
      );
    });
  });

  it("keeps every installation at startup when the active one cannot be identified", async ({
    signal,
  }) => {
    const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect, { signal });
    await withRelease("2026.10.26\n", async ({ directory, create }) => {
      const root = join(directory, "tools", "yt-dlp");
      const ytdlp = create();
      await run(ytdlp.install());
      await finished(ytdlp, signal);
      await writeFile(join(root, "active.json"), "{");
      const before = await readdir(root);
      const reopened = create();
      await run(reopened.removeObsolete());
      expect(await readdir(root)).toEqual(before);
      expect((await run(reopened.status())).managed).toEqual({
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
