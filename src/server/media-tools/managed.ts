import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { Effect, Result, Schema } from "effect";
import type {
  ToolAvailability,
  ToolDownload,
  ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import { downloadFile, type DownloadSource } from "../files/download.ts";
import { errorMessage, MediaError } from "../media/error.ts";
import { executableName, makeExecutable } from "../process/platform.ts";
import { extractMembers, tarExecutable } from "./archive.ts";

const execute = promisify(execFile);
const idleInstallation: ToolInstallation = { phase: "idle", downloadedBytes: 0, error: null };

function reconcileInstallation(current: ToolInstallation, ready: boolean): ToolInstallation {
  if (ready && current.phase !== "idle" && current.phase !== "complete") return idleInstallation;
  if (!ready && current.phase === "complete") return idleInstallation;
  return current;
}
const ActiveInstallation = Schema.Struct({
  directory: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9.-]+$/u)),
});
type LocatedTool = { status: ToolAvailability; path: string | null };

export type ToolsStatus<Name extends string> = { readonly [Tool in Name]: ToolAvailability } & {
  readonly download: ToolDownload | null;
  readonly installation: ToolInstallation;
};

export type ToolArtifact = DownloadSource &
  (
    | { kind: "file"; filename: string }
    | { kind: "archive"; members: Readonly<Record<string, string>> }
  );

export interface ToolPackage {
  id: string;
  provider: string;
  sourceUrl: string;
  version: string;
  glibc?: readonly [number, number];
  artifacts: readonly [ToolArtifact, ...ToolArtifact[]];
}

const downloadBytes = (selected: ToolPackage) =>
  selected.artifacts.reduce((total, artifact) => total + artifact.bytes, 0);

export interface ManagedExecutable {
  label: string;
  filename: string;
  setting: string;
  configuredPath: string | undefined;
  versionArguments: string[];
  readVersion: (output: string) => string | undefined;
}

export interface ManagedToolsDefinition<Name extends string, Status extends ToolsStatus<Name>> {
  name: string;
  directory: string;
  manualSetup: string;
  executables: Record<Name, ManagedExecutable>;
  status: Schema.Codec<Status, unknown>;
}

export interface ManagedToolsOptions {
  build: ToolPackage | null;
  environment?: NodeJS.ProcessEnv;
  run?: typeof runExecutable;
  onInstallationError?: (error: MediaError) => void;
}

export async function runExecutable(path: string, args: string[], signal: AbortSignal) {
  const { stdout } = await execute(path, args, {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 1024 * 1024,
    windowsHide: true,
    signal,
  });
  return stdout;
}

export function createManagedTools<Name extends string, Status extends ToolsStatus<Name>>(
  definition: ManagedToolsDefinition<Name, Status>,
  dataDirectory: string,
  {
    build,
    environment = process.env,
    run = runExecutable,
    onInstallationError,
  }: ManagedToolsOptions,
) {
  const root = join(dataDirectory, "tools", definition.directory);
  const activePath = join(root, "active.json");
  const staging = join(root, ".installing");
  const lifetime = new AbortController();
  let installation: ToolInstallation = idleInstallation;
  let running: Promise<void> | undefined;

  const toolsError = (cause: unknown) =>
    cause instanceof MediaError
      ? cause
      : MediaError.withParameters(
          "unavailable",
          "toolsPreparation",
          { tools: definition.name },
          cause,
        );

  const inspectExecutable = async (
    path: string,
    executable: ManagedExecutable,
    source: "configured" | "managed" | "system",
    signal: AbortSignal,
  ): Promise<LocatedTool> => {
    try {
      const version = executable.readVersion(await run(path, executable.versionArguments, signal));
      if (!version) throw new Error("Unexpected executable version output");
      return { path, status: { state: "ready", source, version } };
    } catch {
      return {
        path: null,
        status: {
          state: "broken",
          source,
          message:
            source === "configured"
              ? errorMessage("toolMisconfigured", {
                  name: executable.label,
                  setting: executable.setting,
                })
              : errorMessage("toolBroken", { name: executable.label, tools: definition.name }),
        },
      };
    }
  };

  const locate = async (
    executable: ManagedExecutable,
    signal: AbortSignal,
  ): Promise<LocatedTool> => {
    const configured = executable.configuredPath;
    if (configured)
      return inspectExecutable(
        /[/\\]/u.test(configured) ? resolve(configured) : configured,
        executable,
        "configured",
        signal,
      );
    const filename = executableName(executable.filename);
    try {
      const active = Schema.decodeUnknownSync(ActiveInstallation)(
        JSON.parse(await readFile(activePath, "utf8")),
      );
      return inspectExecutable(
        join(root, active.directory, filename),
        executable,
        "managed",
        signal,
      );
    } catch (cause) {
      if (!(cause instanceof Error && "code" in cause && cause.code === "ENOENT")) {
        return {
          path: null,
          status: {
            state: "broken",
            source: "managed",
            message: errorMessage("toolsInvalid", { tools: definition.name }),
          },
        };
      }
    }
    for (const entry of (environment.PATH ?? "").split(delimiter)) {
      const directory = entry.replace(/^"|"$/gu, "");
      if (!isAbsolute(directory)) continue;
      const path = join(directory, filename);
      try {
        await access(path, constants.F_OK);
      } catch (cause) {
        if (cause instanceof Error && "code" in cause && cause.code === "ENOENT") continue;
        throw cause;
      }
      return inspectExecutable(path, executable, "system", signal);
    }
    return { path: null, status: { state: "missing" } };
  };

  const inspect = () =>
    Effect.tryPromise({
      try: async (signal) => {
        const observed = installation;
        const tools = await Promise.all(
          Object.entries<ManagedExecutable>(definition.executables).map(
            async ([name, executable]) =>
              [name, (await locate(executable, signal)).status] as const,
          ),
        );
        const availabilities = tools.map(([, availability]) => availability);
        const allReady = availabilities.every((availability) => availability.state === "ready");
        if (!running && installation === observed)
          installation = reconcileInstallation(installation, allReady);
        return {
          tools: availabilities,
          status: Schema.decodeUnknownSync(definition.status)({
            ...Object.fromEntries(tools),
            download: build
              ? {
                  provider: build.provider,
                  sourceUrl: build.sourceUrl,
                  version: build.version,
                  bytes: downloadBytes(build),
                }
              : null,
            installation,
          }),
        };
      },
      catch: toolsError,
    });
  const status = () => inspect().pipe(Effect.map((current) => current.status));

  const installBuild = (selected: ToolPackage) =>
    Effect.tryPromise({
      try: async (parentSignal) => {
        const signal = AbortSignal.any([
          parentSignal,
          lifetime.signal,
          AbortSignal.timeout(10 * 60 * 1000),
        ]);
        await mkdir(root, { recursive: true });
        const directoryName = `${selected.id}-${randomUUID()}`;
        const destination = join(root, directoryName);
        const activeTemporary = join(root, `.active-${randomUUID()}`);
        let activated = false;
        try {
          if (selected.artifacts.some((artifact) => artifact.kind === "archive")) {
            try {
              await runExecutable(tarExecutable(), ["--version"], signal);
            } catch (cause) {
              throw MediaError.withParameters(
                "unavailable",
                "toolsArchiver",
                { tools: definition.name },
                cause,
              );
            }
          }
          await rm(staging, { recursive: true, force: true });
          await mkdir(staging);
          const downloads = selected.artifacts.map((artifact, index) => ({
            artifact,
            path: join(staging, `download-${index}`),
          }));
          const totalBytes = downloadBytes(selected);
          let completedBytes = 0;
          installation = { phase: "downloading", downloadedBytes: 0, error: null };
          for (const { artifact, path } of downloads) {
            await downloadFile(artifact, path, signal, (bytes) => {
              const downloadedBytes = completedBytes + bytes;
              installation = {
                ...installation,
                downloadedBytes,
                phase: downloadedBytes === totalBytes ? "verifying" : "downloading",
              };
            });
            completedBytes += artifact.bytes;
          }
          installation = { ...installation, phase: "verifying" };
          const unpacked = join(staging, "unpacked");
          await mkdir(unpacked);
          installation = { ...installation, phase: "extracting" };
          for (const { artifact, path } of downloads) {
            if (artifact.kind === "file") await rename(path, join(unpacked, artifact.filename));
            else await extractMembers(path, artifact.members, unpacked, signal);
          }
          installation = { ...installation, phase: "validating" };
          for (const executable of Object.values<ManagedExecutable>(definition.executables)) {
            const path = join(unpacked, executableName(executable.filename));
            await makeExecutable(path);
            const inspected = await inspectExecutable(path, executable, "managed", signal);
            if (inspected.status.state !== "ready")
              throw MediaError.withParameters("unavailable", "toolUnusable", {
                name: executable.label,
              });
          }
          await rename(unpacked, destination);
          await writeFile(activeTemporary, JSON.stringify({ directory: directoryName }), {
            flag: "wx",
          });
          await rename(activeTemporary, activePath);
          activated = true;
          installation = { ...installation, phase: "complete" };
        } finally {
          await rm(activeTemporary, { force: true });
          await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          if (!activated)
            await rm(destination, {
              recursive: true,
              force: true,
              maxRetries: 3,
              retryDelay: 100,
            });
        }
      },
      catch: toolsError,
    });

  return {
    status,
    resolve: (name: Name) =>
      Effect.tryPromise({
        try: async (signal) => {
          const executable = definition.executables[name];
          const found = await locate(executable, signal);
          if (found.path) return found.path;
          if (found.status.state === "broken")
            throw new MediaError("unavailable", found.status.message);
          throw MediaError.withParameters("unavailable", "toolUnavailable", {
            name: executable.label,
            tools: definition.name,
            setting: executable.setting,
          });
        },
        catch: toolsError,
      }),
    install: () =>
      Effect.gen(function* () {
        if (running) return yield* status();
        const current = yield* inspect();
        if (running) return yield* status();
        for (const tool of current.tools) {
          if (tool.state === "broken" && tool.source === "configured")
            return yield* Effect.fail(new MediaError("unavailable", tool.message));
        }
        if (current.tools.every((tool) => tool.state === "ready")) return current.status;
        if (!build)
          return yield* Effect.fail(
            MediaError.withParameters("unavailable", "toolsUnsupported", {
              tools: definition.name,
              detail: definition.manualSetup,
            }),
          );
        if (lifetime.signal.aborted)
          return yield* Effect.fail(
            MediaError.withParameters("unavailable", "toolsShutdown", { tools: definition.name }),
          );
        installation = { phase: "downloading", downloadedBytes: 0, error: null };
        running = Effect.runPromise(Effect.result(installBuild(build)))
          .then((result) => {
            if (Result.isFailure(result)) {
              installation = { ...installation, phase: "failed", error: result.failure.message };
              onInstallationError?.(result.failure);
            }
            return undefined;
          })
          .finally(() => {
            running = undefined;
          });
        return { ...current.status, installation };
      }),
    close: () =>
      Effect.promise(async () => {
        lifetime.abort();
        await running;
      }),
  };
}
