import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  access,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { rmSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { Effect, Result, Schema } from "effect";
import type {
  ManagedCopy,
  ToolAvailability,
  ToolDownload,
  ToolInstallation,
} from "../../shared/contracts/media-tools.ts";
import { downloadFile, type DownloadSource } from "../files/download.ts";
import { idleInstallation, reconcileInstallation } from "../files/installation.ts";
import { errorMessage, MediaError } from "../media/error.ts";
import { executableName, makeExecutable } from "../process/platform.ts";
import { extractMembers, tarExecutable } from "./archive.ts";

const execute = promisify(execFile);
const installationDirectory =
  /^[a-z]+-(?<version>\d+(?:[.-]\d+)*)-(?:win32|linux|darwin|macos)(?:-[a-z0-9]+)?-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;
const ActiveInstallation = Schema.Struct({
  directory: Schema.String.check(Schema.isPattern(installationDirectory)),
});
type ActiveInstallation = typeof ActiveInstallation.Type;
type ActivePointer = ActiveInstallation | "none" | "invalid";
type LocatedTool = { status: ToolAvailability; path: string | null; usableAlone?: boolean };

const temporaryPointer = /^\.active-[\da-f-]{36}$/u;
const stagingDirectory = ".installing";
const missingTool: LocatedTool = { path: null, status: { state: "missing" } };

export type ToolsStatus<Name extends string> = { readonly [Tool in Name]: ToolAvailability } & {
  readonly download: ToolDownload | null;
  readonly managed: ManagedCopy;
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
  license: ToolDownload["license"];
  sourceUrl: string;
  version: string;
  glibc?: readonly [number, number];
  artifacts: readonly [ToolArtifact, ...ToolArtifact[]];
}

const downloadBytes = (selected: ToolPackage) =>
  selected.artifacts.reduce((total, artifact) => total + artifact.bytes, 0);

const removeDirectory = (path: string) =>
  rm(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });

function isNewerVersion(candidate: string, installed: string) {
  const [candidateParts, installedParts] = [candidate, installed].map((version) =>
    version.split(/[.-]/u).map(Number),
  );
  for (const [index, part] of (candidateParts ?? []).entries()) {
    const difference = part - (installedParts?.[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

const replacesInstallation = (build: ToolPackage, { directory }: ActiveInstallation) =>
  isNewerVersion(build.version, installationDirectory.exec(directory)?.groups?.version ?? "");

function isInsideDirectory(directory: string, candidate: string) {
  const base = process.platform === "win32" ? directory.toLowerCase() : directory;
  const target = process.platform === "win32" ? candidate.toLowerCase() : candidate;
  const offset = relative(base, target);
  return (
    offset === "" || (offset !== ".." && !offset.startsWith(`..${sep}`) && !isAbsolute(offset))
  );
}

async function referencedPaths(configuredPath: string) {
  const resolved = resolve(configuredPath);
  const paths = new Set<string>([resolved]);
  const target = await realpath(resolved).catch(() => null);
  if (target) paths.add(target);
  for (let current = dirname(resolved); ; current = dirname(current)) {
    const real = await realpath(current).catch(() => null);
    if (real) paths.add(real);
    const parent = dirname(current);
    if (parent === current) break;
  }
  return paths;
}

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
  const staging = join(root, stagingDirectory);
  const executables = Object.entries<ManagedExecutable>(definition.executables);
  const lifetime = new AbortController();
  let installation: ToolInstallation = idleInstallation();
  let running: Promise<void> | undefined;
  let replacingReadyTools = false;
  let activeRevision = 0;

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
              : errorMessage(source === "managed" ? "toolBroken" : "systemToolBroken", {
                  name: executable.label,
                  tools: definition.name,
                }),
        },
      };
    }
  };

  const readActive = async (): Promise<ActivePointer> => {
    try {
      return Schema.decodeUnknownSync(ActiveInstallation)(
        JSON.parse(await readFile(activePath, "utf8")),
      );
    } catch (cause) {
      return cause instanceof Error && "code" in cause && cause.code === "ENOENT"
        ? "none"
        : "invalid";
    }
  };

  const inspectManaged = (
    active: ActiveInstallation | "invalid",
    executable: ManagedExecutable,
    signal: AbortSignal,
  ): Promise<LocatedTool> | LocatedTool =>
    active === "invalid"
      ? {
          path: null,
          status: {
            state: "broken",
            source: "managed",
            message: errorMessage("toolsInvalid", { tools: definition.name }),
          },
        }
      : inspectExecutable(
          join(root, active.directory, executableName(executable.filename)),
          executable,
          "managed",
          signal,
        );

  const locateSystem = async (
    searched: readonly ManagedExecutable[],
    standalone: ManagedExecutable | undefined,
    signal: AbortSignal,
  ): Promise<LocatedTool[]> => {
    const candidates: LocatedTool[][] = [];
    for (const entry of new Set((environment.PATH ?? "").split(delimiter))) {
      const directory = entry.replace(/^"|"$/gu, "");
      if (!isAbsolute(directory)) continue;
      const found = await Promise.all(
        searched.map(async (executable) => {
          const path = join(directory, executableName(executable.filename));
          try {
            await access(path);
          } catch (cause) {
            if (
              cause instanceof Error &&
              "code" in cause &&
              (cause.code === "ENOENT" || cause.code === "ENOTDIR")
            )
              return missingTool;
          }
          return inspectExecutable(path, executable, "system", signal);
        }),
      );
      signal.throwIfAborted();
      if (found.every((tool) => tool.path)) return found;
      candidates.push(found);
    }
    const byPreference = standalone ? [standalone] : searched;
    const incompleteInstallation = byPreference
      .map((executable) =>
        candidates.find((candidate) => candidate[searched.indexOf(executable)]?.path),
      )
      .find((candidate) => candidate !== undefined);
    return (
      incompleteInstallation?.map((tool, index) => ({
        ...tool,
        usableAlone: candidates.some((candidate) => candidate[index]?.path),
      })) ??
      searched.map(
        (_, index) =>
          candidates
            .map((candidate) => candidate[index])
            .find((tool) => tool?.status.state === "broken") ?? missingTool,
      )
    );
  };

  const locate = async (
    active: ActivePointer,
    standalone: Name | undefined,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, LocatedTool>> => {
    const located = new Map<string, LocatedTool>();
    const requested = executables.filter(([name]) => !standalone || name === standalone);
    await Promise.all(
      requested.map(async ([name, executable]) => {
        const configured = executable.configuredPath;
        if (configured)
          located.set(
            name,
            await inspectExecutable(
              /[/\\]/u.test(configured) ? resolve(configured) : configured,
              executable,
              "configured",
              signal,
            ),
          );
        else if (active !== "none")
          located.set(name, await inspectManaged(active, executable, signal));
      }),
    );
    if (requested.some(([name]) => !located.has(name))) {
      const searched = executables.filter(([, executable]) => !executable.configuredPath);
      const found = await locateSystem(
        searched.map(([, executable]) => executable),
        standalone && definition.executables[standalone],
        signal,
      );
      for (const [index, [name]] of searched.entries())
        located.set(name, found[index] ?? missingTool);
    }
    return located;
  };

  const managedCopy = (active: ActivePointer, tools: readonly ToolAvailability[]): ManagedCopy => {
    const installed = active !== "none";
    const usable =
      build &&
      executables.some(([, executable]) => !executable.configuredPath) &&
      !tools.some((tool) => tool.state === "broken" && tool.source === "configured");
    if (!usable) return { installed, action: null };
    if (active === "none") return { installed, action: "install" };
    if (
      active === "invalid" ||
      tools.some((tool) => tool.state === "broken" && tool.source === "managed")
    )
      return { installed, action: "repair" };
    return { installed, action: replacesInstallation(build, active) ? "update" : null };
  };

  const inspect = () =>
    Effect.tryPromise({
      try: async (signal) => {
        let revision: number;
        let observed: ToolInstallation;
        let active: ActivePointer;
        let located: ReadonlyMap<string, LocatedTool>;
        do {
          revision = activeRevision;
          observed = installation;
          active = await readActive();
          located = await locate(active, undefined, signal);
        } while (revision !== activeRevision);
        const entries = executables.map(
          ([name]) => [name, (located.get(name) ?? missingTool).status] as const,
        );
        const tools = entries.map(([, availability]) => availability);
        const allReady = tools.every((availability) => availability.state === "ready");
        const failedReplacement = replacingReadyTools && installation.phase === "failed";
        if (!running && installation === observed && !failedReplacement)
          installation = reconcileInstallation(installation, allReady);
        const managed = managedCopy(active, tools);
        return {
          tools,
          allReady,
          managed,
          status: Schema.decodeUnknownSync(definition.status)({
            ...Object.fromEntries(entries),
            download: build
              ? {
                  provider: build.provider,
                  license: build.license,
                  sourceUrl: build.sourceUrl,
                  version: build.version,
                  bytes: downloadBytes(build),
                }
              : null,
            managed,
            usableSeparately: [...located.values()].every((tool) => tool.path || tool.usableAlone),
            installation,
          }),
        };
      },
      catch: toolsError,
    });
  const status = () => inspect().pipe(Effect.map((current) => current.status));

  const requirePath = (name: Name, located: ReadonlyMap<string, LocatedTool>) => {
    const executable = definition.executables[name];
    const { path, status: availability } = located.get(name) ?? missingTool;
    if (path) return path;
    if (availability.state === "broken") throw new MediaError("unavailable", availability.message);
    throw MediaError.withParameters("unavailable", "toolUnavailable", {
      name: executable.label,
      tools: definition.name,
      setting: executable.setting,
    });
  };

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
          await removeDirectory(staging);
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
          activeRevision++;
        } finally {
          if (activated) await removeDirectory(staging).catch(() => undefined);
          else {
            await rm(activeTemporary, { force: true });
            await removeDirectory(staging);
            await removeDirectory(destination);
          }
        }
      },
      catch: toolsError,
    });

  return {
    status,
    resolve: (name: Name) =>
      Effect.tryPromise({
        try: async (signal) => requirePath(name, await locate(await readActive(), name, signal)),
        catch: toolsError,
      }),
    resolveTogether: (first: Name, second: Name) =>
      Effect.tryPromise({
        try: async (signal) => {
          const located = await locate(await readActive(), undefined, signal);
          return [requirePath(first, located), requirePath(second, located)] as const;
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
        if (!current.managed.action && current.allReady) return current.status;
        if (!build || !current.managed.action)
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
        replacingReadyTools = current.allReady;
        running = Effect.runPromise(Effect.result(installBuild(build)))
          .then((result) => {
            if (Result.isFailure(result)) {
              installation = { ...installation, phase: "failed", error: result.failure.message };
              onInstallationError?.(result.failure);
            } else installation = { ...installation, phase: "complete" };
            return undefined;
          })
          .finally(() => {
            running = undefined;
          });
        return { ...current.status, installation };
      }),
    remove: () =>
      Effect.gen(function* () {
        if (running)
          return yield* Effect.fail(
            MediaError.withParameters("conflict", "toolsBusy", { tools: definition.name }),
          );
        yield* Effect.try({
          try: () => rmSync(activePath, { force: true }),
          catch: (cause) =>
            MediaError.withParameters("storage", "toolsRemoval", { tools: definition.name }, cause),
        });
        activeRevision++;
        installation = idleInstallation();
        return yield* status();
      }),
    removeObsolete: () =>
      Effect.gen(function* () {
        const active = yield* Effect.promise(readActive);
        const entries = yield* Effect.tryPromise({
          try: () => readdir(root, { withFileTypes: true }),
          catch: (cause) => cause,
        }).pipe(
          Effect.catch((cause) =>
            cause instanceof Error && "code" in cause && cause.code === "ENOENT"
              ? Effect.succeed([])
              : Effect.logError("Could not check for old tool installations.", cause).pipe(
                  Effect.as([]),
                ),
          ),
        );
        const configuredPaths = yield* Effect.promise(async () => {
          const paths = new Set<string>();
          for (const [, { configuredPath }] of executables) {
            if (!configuredPath || !/[/\\]/u.test(configuredPath)) continue;
            for (const path of await referencedPaths(configuredPath)) paths.add(path);
          }
          return paths;
        });
        const resolvedRoot = resolve(root);
        const rootPath = yield* Effect.promise(() => realpath(root).catch(() => resolvedRoot));
        for (const entry of entries) {
          const obsolete = entry.isDirectory()
            ? entry.name === stagingDirectory ||
              (active !== "invalid" &&
                installationDirectory.test(entry.name) &&
                (active === "none" || entry.name !== active.directory))
            : entry.isFile() && temporaryPointer.test(entry.name);
          if (!obsolete) continue;
          const candidateDirectories = [join(resolvedRoot, entry.name), join(rootPath, entry.name)];
          const referenced = [...configuredPaths].some((path) =>
            candidateDirectories.some((directory) => isInsideDirectory(directory, path)),
          );
          if (referenced) continue;
          yield* Effect.tryPromise(() => removeDirectory(join(root, entry.name))).pipe(
            Effect.catch((cause) =>
              Effect.logError("Could not remove an old tool installation.", cause),
            ),
          );
        }
      }),
    close: () =>
      Effect.promise(async () => {
        lifetime.abort();
        await running;
      }),
  };
}
