import { Schema } from "effect";

export const TranscriptionModelId = Schema.Literals([
  "parakeet-ultra-q8",
  "cohere-transcribe-2-q8",
  "cohere-transcribe-2-nano-q8",
]);
export type TranscriptionModelId = typeof TranscriptionModelId.Type;
export const defaultTranscriptionModelId = "parakeet-ultra-q8" satisfies TranscriptionModelId;
export const SpeakerModelId = Schema.Literals(["nemotron-3-diarization-q8", "pyannote-campplus"]);
export type SpeakerModelId = typeof SpeakerModelId.Type;
export const RetiredSpeakerModelId = Schema.Literals(["sortformer-4spk-q8", "pyannote-wespeaker"]);
export type RetiredSpeakerModelId = typeof RetiredSpeakerModelId.Type;
export const retiredSpeakerModelNames: Record<RetiredSpeakerModelId, string> = {
  "sortformer-4spk-q8": "Sortformer",
  "pyannote-wespeaker": "Pyannote",
};
export const ResultSpeakerModelId = Schema.Literals([
  ...SpeakerModelId.literals,
  ...RetiredSpeakerModelId.literals,
]);
export const ModelId = Schema.Literals([
  ...TranscriptionModelId.literals,
  ...SpeakerModelId.literals,
  "embeddinggemma-300m-q4",
]);
export type ModelId = typeof ModelId.Type;
export const ModelRole = Schema.Literals(["transcription", "speakers", "search"]);
export type ModelRole = typeof ModelRole.Type;
export const activeModelPhases = ["checking", "downloading", "verifying"];
export const ModelInstallation = Schema.Struct({
  phase: Schema.Literals([
    "idle",
    "checking",
    "downloading",
    "verifying",
    "complete",
    "failed",
    "cancelled",
    "interrupted",
  ]),
  downloadedBytes: Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0)),
  error: Schema.NullOr(Schema.String),
});
export type ModelInstallation = typeof ModelInstallation.Type;
export const ModelFileRole = Schema.Literals([
  "transcription",
  "diarization",
  "segmentation",
  "embedding",
  "search",
  "searchData",
  "tokenizer",
  "tokenizerConfig",
]);
export type ModelFileRole = typeof ModelFileRole.Type;
export const ModelStatus = Schema.Struct({
  id: ModelId,
  role: ModelRole,
  name: Schema.String,
  description: Schema.String,
  bytes: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
  parts: Schema.Array(
    Schema.Struct({
      role: Schema.optionalKey(ModelFileRole),
      name: Schema.String,
      bytes: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
    }),
  ),
  sourceUrl: Schema.String,
  license: Schema.String,
  languages: Schema.Array(Schema.String),
  maxSpeakers: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
  state: Schema.Literals(["missing", "ready", "broken"]),
  message: Schema.NullOr(Schema.String),
  installation: ModelInstallation,
});
export type ModelStatus = typeof ModelStatus.Type;
export const TranscriptionModelChoice = Schema.Struct({
  transcriptionModelId: TranscriptionModelId,
});
export type TranscriptionModelChoice = typeof TranscriptionModelChoice.Type;
export const SpeakerLabels = Schema.Struct({ speakerModelId: Schema.NullOr(SpeakerModelId) });
export type SpeakerLabels = typeof SpeakerLabels.Type;
export const CorrectionSetting = Schema.Struct({ correctWithAi: Schema.Boolean });
export type CorrectionSetting = typeof CorrectionSetting.Type;
export const ModelCatalog = Schema.Struct({
  models: Schema.Array(ModelStatus),
  ...TranscriptionModelChoice.fields,
  ...SpeakerLabels.fields,
  ...CorrectionSetting.fields,
});
export type ModelCatalog = typeof ModelCatalog.Type;
