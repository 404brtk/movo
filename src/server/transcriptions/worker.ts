import { writeFile } from "node:fs/promises";
import { Schema } from "effect";
import { TranscribeModel } from "transcribe-cpp";
import { maxSpeakers } from "../../shared/contracts/transcriptions.ts";
import { modelDevice } from "./device.ts";
import { readEngineTranscript } from "./engine-result.ts";
import { firstComputerSpeaker, joinMicrophone, withoutEcho } from "./microphone.ts";
import { readPreparedAudio } from "./prepared-audio.ts";
import { type DiarizationReport, diarizeSpeakers, SpeakerDiarizer } from "./speaker-diarization.ts";
import { assignSpeakers } from "./speakers.ts";

const ownerDisconnected = () => process.kill(process.pid, "SIGKILL");
process.once("disconnect", ownerDisconnected);

async function transcribe(modelPath: string, audioPath: string, microphonePath?: string) {
  const model = await TranscribeModel.load(modelPath, { backend: "auto" });
  try {
    console.log(`MOVO_DEVICE:${JSON.stringify(modelDevice(model))}`);
    if (
      model.arch !== "parakeet" ||
      !model.roles.includes("asr") ||
      model.capabilities.nativeSampleRate !== 16000 ||
      !["word", "token"].includes(model.capabilities.maxTimestampKind)
    )
      throw new Error("The model does not support the required transcription and word timestamps.");
    const pcm = await readPreparedAudio(audioPath);
    console.log("MOVO_PHASE:transcribing");
    const heardIn = async (audio: Buffer) =>
      readEngineTranscript(await model.transcribe(audio, { timestamps: "word" }));
    const transcript = await heardIn(pcm);
    const microphone = microphonePath
      ? withoutEcho(await heardIn(await readPreparedAudio(microphonePath)), transcript)
      : null;
    return { pcm, transcript, microphone };
  } finally {
    model.dispose();
  }
}

function speakerTurns(diarizer: SpeakerDiarizer, pcm: Buffer, speakerLimit: number) {
  console.log("MOVO_PHASE:speakers");
  let reportedPercent = -1;
  const report: DiarizationReport = {
    device: (device) => console.log(`MOVO_SPEAKER_DEVICE:${JSON.stringify(device)}`),
    progress: (fraction) => {
      const percent = Math.floor(fraction * 100);
      if (percent === reportedPercent) return;
      reportedPercent = percent;
      console.log(`MOVO_PROGRESS:${percent}`);
    },
  };
  return diarizeSpeakers(diarizer, pcm, report, speakerLimit);
}

try {
  if (!process.connected) throw new Error("The transcription worker must be started by Movo.");
  const [, , modelPath, audioPath, resultPath, speakerModel, microphonePath, ...unexpected] =
    process.argv;
  if (!modelPath || !audioPath || !resultPath || !speakerModel || unexpected.length > 0)
    throw new Error("Missing transcription worker arguments.");
  const diarizer = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.NullOr(SpeakerDiarizer)))(
    speakerModel,
  );
  console.log("MOVO_PHASE:loading");
  const { pcm, transcript, microphone } = await transcribe(modelPath, audioPath, microphonePath);
  const firstSpeaker = microphone?.words.length ? firstComputerSpeaker : 1;
  const identified =
    diarizer && transcript.words.length > 0
      ? assignSpeakers(
          transcript,
          await speakerTurns(diarizer, pcm, maxSpeakers + 1 - firstSpeaker),
          firstSpeaker,
        )
      : transcript;
  const result = microphone ? joinMicrophone(identified, microphone) : identified;
  await writeFile(resultPath, JSON.stringify(result), { flag: "wx" });
} catch (cause) {
  console.error(
    `ERROR: ${cause instanceof Error ? cause.message : "Could not transcribe this recording."}`,
  );
  process.exitCode = 1;
} finally {
  process.off("disconnect", ownerDisconnected);
  if (process.connected) process.disconnect?.();
}
