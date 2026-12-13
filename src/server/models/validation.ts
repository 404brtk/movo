import { fileURLToPath } from "node:url";
import { Effect, Schema } from "effect";
import { MediaError } from "../media/error.ts";
import { runCommand } from "../process/command.ts";

const EngineValidation = Schema.Struct({
  engineVersion: Schema.String.check(Schema.isMinLength(1)),
});
export function validateModel(path: string | null, signal: AbortSignal) {
  const worker = new URL(
    import.meta.url.endsWith(".ts") ? "./validation-worker.ts" : "./validation-worker.js",
    import.meta.url,
  );
  return Effect.runPromise(
    runCommand(process.execPath, [fileURLToPath(worker), path ?? "--probe"], {
      timeoutMs: 120000,
    }).pipe(
      Effect.flatMap((output) =>
        Effect.try({
          try: () => {
            const line = output.split("\n").findLast((value) => value.startsWith("MOVO_MODEL:"));
            if (!line) throw new Error("The model worker returned no result.");
            return Schema.decodeUnknownSync(EngineValidation)(
              JSON.parse(line.slice("MOVO_MODEL:".length)),
            );
          },
          catch: (cause) => MediaError.fromCode("unavailable", "modelValidation", cause),
        }),
      ),
      Effect.mapError((cause) =>
        MediaError.withParameters(
          "unavailable",
          process.platform === "win32" ? "engineValidationWindows" : "engineValidation",
          { detail: cause.message },
          cause,
        ),
      ),
    ),
    { signal },
  );
}
