import { Cause, Effect, Exit, Schema } from "effect";
import { MediaFileName, MediaId } from "../shared/contracts/media.ts";
import { TagIds } from "../shared/contracts/tags.ts";
import { MediaError } from "./media/error.ts";
import type { createMediaLibrary } from "./media/library.ts";
import type { MediaTools } from "./media-tools/tools.ts";
import type { Transcriptions } from "./transcriptions/jobs.ts";

const Token = Schema.String.check(Schema.isUUID(4));
const DesktopCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("import"),
    token: Token,
    path: Schema.String,
    name: Schema.optional(MediaFileName),
    tagIds: TagIds,
    transcribe: Schema.Boolean,
  }),
  Schema.Struct({
    type: Schema.Literal("saveCapture"),
    token: Token,
    path: Schema.String,
    name: MediaFileName,
    tagIds: TagIds,
    transcribe: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("cancel"), token: Token }),
  Schema.Struct({ type: Schema.Literal("file"), token: Token, mediaId: MediaId }),
  Schema.Struct({
    type: Schema.Literal("prepareCapture"),
    token: Token,
    tagIds: TagIds,
    transcribe: Schema.Boolean,
  }),
]);

type DesktopServices = {
  library: Pick<
    ReturnType<typeof createMediaLibrary>,
    "importPath" | "file" | "requireTags" | "existingTagIds"
  >;
  transcriptions: Pick<Transcriptions, "check">;
  tools: Pick<MediaTools, "resolve">;
};

function desktopOperation(
  command: Exclude<typeof DesktopCommand.Type, { type: "cancel" }>,
  { library, transcriptions, tools }: DesktopServices,
  signal: AbortSignal,
) {
  return Effect.gen(function* () {
    if (command.type === "file") {
      const { path, item } = yield* library.file(command.mediaId);
      return { path, name: item.originalName, size: item.byteSize };
    }
    if (command.transcribe) yield* transcriptions.check();
    if (command.type === "prepareCapture") {
      yield* library.requireTags(command.tagIds);
      return { ffmpeg: yield* tools.resolve("ffmpeg") };
    }
    const { path, name, transcribe } = command;
    const tagIds =
      command.type === "saveCapture"
        ? yield* library.existingTagIds(command.tagIds)
        : command.tagIds;
    const item = yield* library.importPath(path, tagIds, transcribe, signal, name);
    return { item };
  });
}

function reply(token: string, result: unknown) {
  process.stdout.write(`MOVO_REPLY ${JSON.stringify({ token, result })}\n`);
}

export function desktopSession(services: DesktopServices) {
  return Effect.suspend(() => {
    const active = new Map<string, { controller: AbortController; finished: Promise<void> }>();
    const input = process.stdin.setEncoding("utf8");
    const session = Effect.callback<void>((resume) => {
      const receive = (line: string) => {
        let command: typeof DesktopCommand.Type;
        let payload: unknown;
        try {
          payload = JSON.parse(line);
          command = Schema.decodeUnknownSync(DesktopCommand)(payload);
        } catch {
          if (Schema.is(Schema.Struct({ token: Token }))(payload))
            return reply(payload.token, {
              ...MediaError.fromCode("invalid", "desktopRequest").response,
              rejected: false,
            });
          resume(Effect.die(new Error("Invalid desktop command.")));
          return;
        }
        const { token } = command;
        if (command.type === "cancel") {
          active.get(token)?.controller.abort();
          return;
        }
        if (active.has(token)) {
          resume(Effect.die(new Error("Duplicate desktop request.")));
          return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        const finished = Effect.runPromiseExit(desktopOperation(command, services, signal), {
          signal,
        }).then((exit) => {
          active.delete(token);
          if (Exit.isSuccess(exit)) return reply(token, exit.value);
          if (signal.aborted)
            return reply(token, {
              ...MediaError.fromCode("invalid", "importCancelled").response,
              rejected: false,
            });
          const error = Cause.squash(exit.cause);
          if (!(error instanceof MediaError) || error.reason === "storage") console.error(error);
          return reply(token, {
            ...(error instanceof MediaError
              ? error
              : MediaError.fromCode("storage", "localFileOperation")
            ).response,
            rejected:
              error instanceof MediaError &&
              ["invalid", "tooLarge", "unsupported", "notFound"].includes(error.reason),
          });
        });
        active.set(token, { controller, finished });
      };
      let pending = "";
      input.on("data", (chunk: string) => {
        const commands = (pending + chunk).split("\n");
        pending = commands.pop() ?? "";
        for (const command of commands) receive(command);
      });
      input.once("end", () => resume(Effect.void));
      input.once("error", (error) => resume(Effect.die(error)));
    });
    return session.pipe(
      Effect.ensuring(
        Effect.promise(async () => {
          input.destroy();
          for (const { controller } of active.values()) controller.abort();
          await Promise.all(Array.from(active.values(), ({ finished }) => finished));
        }),
      ),
    );
  });
}
