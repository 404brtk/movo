import { Effect, Exit } from "effect";
import { expect, it, vi } from "vitest";
import { desktopOperation } from "../../../src/server/desktop.ts";
import { MediaError } from "../../../src/server/media/error.ts";

type Services = Parameters<typeof desktopOperation>[1];

const token = "4f0c1f4e-8a5e-4c43-9d0e-2b7f8a6c1d3e";

function services(transcriptionReady: boolean) {
  const order: string[] = [];
  const importPath = vi.fn<Services["library"]["importPath"]>(() => Effect.die("unused"));
  const resolve = vi.fn<Services["tools"]["resolve"]>((name) =>
    Effect.sync(() => {
      order.push(name);
      return `/tools/${name}`;
    }),
  );
  return {
    order,
    importPath,
    resolve,
    library: { importPath, file: () => Effect.die("unused") },
    transcriptions: {
      check: () =>
        Effect.sync(() => order.push("check")).pipe(
          Effect.andThen(
            transcriptionReady
              ? Effect.void
              : Effect.fail(MediaError.fromCode("unavailable", "localFileOperation")),
          ),
        ),
    },
    tools: { resolve },
  } satisfies Services & Record<string, unknown>;
}

const prepare = (transcribe: boolean, given: Services) =>
  Effect.runPromiseExit(
    desktopOperation(
      { type: "prepareCapture", token, transcribe },
      given,
      new AbortController().signal,
    ),
  );

it("prepares a capture with the FFmpeg path after confirming transcription can run", async () => {
  const ready = services(true);
  expect(await prepare(true, ready)).toEqual(Exit.succeed({ ffmpeg: "/tools/ffmpeg" }));
  expect(ready.order).toEqual(["check", "ffmpeg"]);

  const unavailable = services(false);
  expect(Exit.isFailure(await prepare(true, unavailable))).toBe(true);
  expect(unavailable.resolve).not.toHaveBeenCalled();

  const withoutTranscription = services(false);
  expect(Exit.isSuccess(await prepare(false, withoutTranscription))).toBe(true);
  expect(withoutTranscription.order).toEqual(["ffmpeg"]);
});

it("imports a path under the name the desktop shell chose", async () => {
  const ready = services(true);
  const signal = new AbortController().signal;
  await Effect.runPromiseExit(
    desktopOperation(
      {
        type: "import",
        token,
        path: "/captures/0b9f.m4a",
        name: "Spotify 16.12.2026 14.30.m4a",
        tagIds: [],
        transcribe: false,
      },
      ready,
      signal,
    ),
  );
  expect(ready.importPath).toHaveBeenCalledWith(
    "/captures/0b9f.m4a",
    [],
    false,
    signal,
    "Spotify 16.12.2026 14.30.m4a",
  );
});
