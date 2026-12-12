import { Cause, Effect, Exit, Schema } from "effect";
import { MediaId } from "../shared/contracts/media.ts";
import { TagIds } from "../shared/contracts/tags.ts";
import { MediaError } from "./media/error.ts";
import type { createMediaLibrary } from "./media/library.ts";
import type { Transcriptions } from "./transcriptions/jobs.ts";

const Token = Schema.String.check(Schema.isUUID(4));
const DesktopCommand = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("import"),
    token: Token,
    path: Schema.String,
    tagIds: TagIds,
    transcribe: Schema.Boolean,
  }),
  Schema.Struct({ type: Schema.Literal("cancel"), token: Token }),
  Schema.Struct({ type: Schema.Literal("file"), token: Token, mediaId: MediaId }),
]);

function reply(token: string, result: unknown) {
  process.stdout.write(`MOVO_REPLY ${JSON.stringify({ token, result })}\n`);
}

export function desktopSession(
  library: Pick<ReturnType<typeof createMediaLibrary>, "importPath" | "file">,
  transcriptions: Pick<Transcriptions, "check">,
) {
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
        const operation = Effect.gen(function* () {
          if (command.type === "file") {
            const { path, item } = yield* library.file(command.mediaId);
            return { path, name: item.originalName, size: item.byteSize };
          }
          const { path, tagIds, transcribe } = command;
          if (transcribe) yield* transcriptions.check();
          const item = yield* library.importPath(path, tagIds, transcribe, signal);
          return { item };
        });
        const finished = Effect.runPromiseExit(operation, { signal }).then((exit) => {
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
