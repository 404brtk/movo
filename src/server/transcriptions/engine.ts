import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Effect, Schema } from "effect";
import type { SpeakerModelId, TranscriptionModelId } from "../../shared/contracts/models.ts";
import {
  PhaseProgress,
  Transcript,
  TranscriptionDevice,
} from "../../shared/contracts/transcriptions.ts";
import { MediaError } from "../media/error.ts";
import { localMediaOptions } from "../media/probe.ts";
import type { MediaTools } from "../media-tools/tools.ts";
import type { Models } from "../models/models.ts";
import { runCommand } from "../process/command.ts";
import type { ChosenModels, TranscriptionReport, TranscriptionRequest } from "./jobs.ts";
import { preparedSampleRate } from "./prepared-audio.ts";
import { SpeakerDiarizer } from "./speaker-diarization.ts";

const EnginePhase = Schema.Literals(["loading", "transcribing", "speakers"]);

const readDevice = (line: string, prefix: string) =>
  Schema.decodeUnknownSync(TranscriptionDevice)(JSON.parse(line.slice(prefix.length)));

const separateTrackNames = { computer: "movo computer", microphone: "movo microphone" };
const AudioTracks = Schema.fromJsonString(
  Schema.Struct({
    streams: Schema.Array(
      Schema.Struct({
        index: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
        tags: Schema.optional(Schema.Struct({ handler_name: Schema.optional(Schema.String) })),
      }),
    ),
  }),
);

const preparedTrack = (track: string, path: string) => [
  "-map",
  track,
  "-vn",
  "-sn",
  "-dn",
  "-ac",
  "1",
  "-ar",
  String(preparedSampleRate),
  "-c:a",
  "pcm_f32le",
  "-f",
  "f32le",
  path,
];

const preparationFailed = (cause: unknown) =>
  MediaError.fromCode("unsupported", "audioPreparation", cause);

const missingFile = () => MediaError.fromCode("unavailable", "modelFile");

export function createTranscriptionEngine(
  tools: Pick<MediaTools, "resolveTogether">,
  models: Pick<Models, "resolve">,
  run = runCommand,
) {
  const transcriber = (modelId: TranscriptionModelId) =>
    Effect.all({
      executables: tools.resolveTogether("ffmpeg", "ffprobe"),
      model: models.resolve(modelId),
    }).pipe(
      Effect.flatMap(({ model, executables: [ffmpeg, ffprobe] }) =>
        model.transcription
          ? Effect.succeed({ ffmpeg, ffprobe, modelPath: model.transcription })
          : Effect.fail(missingFile()),
      ),
    );
  const diarizer = (speakerModelId: SpeakerModelId | null) =>
    speakerModelId === null
      ? Effect.succeed(null)
      : models.resolve(speakerModelId).pipe(
          Effect.flatMap((files) =>
            Effect.try({
              try: () =>
                Schema.decodeUnknownSync(SpeakerDiarizer)({ model: speakerModelId, ...files }),
              catch: missingFile,
            }),
          ),
        );
  const findTracks = (ffprobe: string, path: string) =>
    run(
      ffprobe,
      [
        "-v",
        "error",
        ...localMediaOptions,
        "-select_streams",
        "a",
        "-show_entries",
        "stream=index:stream_tags=handler_name",
        "-of",
        "json",
        path,
      ],
      { timeoutMs: 15_000 },
    ).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(AudioTracks)),
      Effect.map(({ streams }) => {
        const track = (name: string) => streams.find(({ tags }) => tags?.handler_name === name);
        const computer = track(separateTrackNames.computer);
        const microphone = track(separateTrackNames.microphone);
        return computer && microphone
          ? { audio: `0:${computer.index}`, microphone: `0:${microphone.index}` }
          : { audio: "0:a:0", microphone: null };
      }),
      Effect.mapError(preparationFailed),
    );
  return {
    check: ({ modelId, speakerModelId }: ChosenModels) =>
      Effect.all([transcriber(modelId), diarizer(speakerModelId)]).pipe(Effect.asVoid),
    transcribe: (
      { path, directory, modelId, speakerModelId }: TranscriptionRequest,
      report: TranscriptionReport,
    ) =>
      Effect.gen(function* () {
        const { ffmpeg, ffprobe, modelPath } = yield* transcriber(modelId);
        const speakers = yield* diarizer(speakerModelId);
        const pcm = join(directory, "audio.f32");
        const microphonePcm = join(directory, "microphone.f32");
        const resultPath = join(directory, "result.json");
        report.phase("preparing");
        const tracks = yield* findTracks(ffprobe, path);
        yield* run(
          ffmpeg,
          [
            "-nostdin",
            "-hide_banner",
            "-loglevel",
            "error",
            "-n",
            ...localMediaOptions,
            "-i",
            path,
            ...preparedTrack(tracks.audio, pcm),
            ...(tracks.microphone ? preparedTrack(tracks.microphone, microphonePcm) : []),
          ],
          { timeoutMs: 30 * 60 * 1000 },
        ).pipe(Effect.mapError(preparationFailed));
        const worker = new URL(
          import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js",
          import.meta.url,
        );
        let deviceReported = false;
        yield* run(
          process.execPath,
          [
            fileURLToPath(worker),
            modelPath,
            pcm,
            resultPath,
            JSON.stringify(speakers),
            ...(tracks.microphone ? [microphonePcm] : []),
          ],
          {
            timeoutMs: 6 * 60 * 60 * 1000,
            ipc: true,
            onLine: (line) => {
              if (line.startsWith("MOVO_DEVICE:")) {
                report.device(readDevice(line, "MOVO_DEVICE:"));
                deviceReported = true;
                return;
              }
              if (line.startsWith("MOVO_SPEAKER_DEVICE:")) {
                report.speakerDevice(readDevice(line, "MOVO_SPEAKER_DEVICE:"));
                return;
              }
              if (line.startsWith("MOVO_PROGRESS:")) {
                report.progress(
                  Schema.decodeUnknownSync(PhaseProgress)(
                    Number(line.slice("MOVO_PROGRESS:".length)),
                  ),
                );
                return;
              }
              if (!line.startsWith("MOVO_PHASE:")) return;
              const phase = line.slice("MOVO_PHASE:".length);
              if (!Schema.is(EnginePhase)(phase))
                throw MediaError.fromCode("unsupported", "enginePhase");
              report.phase(phase);
            },
          },
        ).pipe(
          Effect.mapError((cause) =>
            MediaError.withParameters(
              "unavailable",
              "transcriptionFailed",
              { detail: cause.message },
              cause,
            ),
          ),
        );
        return yield* Effect.tryPromise({
          try: async () => {
            if (!deviceReported) throw new Error("The engine did not report its device.");
            const file = await lstat(resultPath);
            if (!file.isFile() || file.size < 1 || file.size > 32 * 1024 * 1024)
              throw new Error("Invalid transcription result file.");
            return Schema.decodeUnknownSync(Transcript)(
              JSON.parse(await readFile(resultPath, "utf8")),
            );
          },
          catch: (cause) => MediaError.fromCode("unsupported", "engineResult", cause),
        });
      }),
  };
}
