import { Schema } from "effect";
import { InterfaceLanguage, TranslationLanguage } from "./languages.ts";
import { MediaId } from "./media.ts";
import { ModelId, SpeakerModelId } from "./models.ts";

export const transcriptionStates = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
  "interrupted",
] as const;
export const transcriptionPhases = [
  "queued",
  "preparing",
  "loading",
  "transcribing",
  "speakers",
  "finished",
] as const;
export type TranscriptionPhase = (typeof transcriptionPhases)[number];
const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
const Milliseconds = Count;
export const maxWordCharacters = 1024;
export const maxTranscriptWords = 1000000;
export const maxSpeakers = 32;
export const maxSpeakerNameCharacters = 80;
export const SpeakerId = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: maxSpeakers }),
);
const singleLine = Schema.makeFilter(
  (name: string) =>
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name) || "A speaker name must be a single line of text.",
);
export const SpeakerName = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(maxSpeakerNameCharacters),
  Schema.makeFilter(
    (name) => name === name.trim() || "A speaker name cannot start or end with spaces.",
  ),
  singleLine,
);
export const TranscriptSpeaker = Schema.Struct({ id: SpeakerId, name: SpeakerName });
export type TranscriptSpeaker = typeof TranscriptSpeaker.Type;
export const TranscriptWord = Schema.Struct({
  startMs: Milliseconds,
  endMs: Milliseconds,
  text: Schema.String.check(Schema.isMaxLength(maxWordCharacters), Schema.isPattern(/^\S+$/u)),
  speaker: Schema.optionalKey(SpeakerId),
}).check(
  Schema.makeFilter((word) => word.endMs >= word.startMs || "A word ends before it starts."),
);
export type TranscriptWord = typeof TranscriptWord.Type;
export const WordReplacement = Schema.Struct({
  firstWord: Count,
  removed: Schema.Array(TranscriptWord),
  inserted: Schema.Array(TranscriptWord),
});
export type WordReplacement = typeof WordReplacement.Type;
export const TranscriptPatch = Schema.Array(WordReplacement);
export type TranscriptPatch = typeof TranscriptPatch.Type;
export const Transcript = Schema.Struct({
  language: Schema.NullOr(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))),
  words: Schema.Array(TranscriptWord).check(Schema.isMaxLength(maxTranscriptWords)),
  speakers: Schema.optionalKey(Schema.Array(TranscriptSpeaker)),
  self: Schema.optionalKey(SpeakerId),
  others: Schema.optionalKey(SpeakerId),
}).check(
  Schema.makeFilter(
    (transcript) =>
      transcript.words.every(
        (word, index) => index === 0 || word.startMs >= (transcript.words[index - 1]?.startMs ?? 0),
      ) || "Words are not in time order.",
  ),
  Schema.makeFilter(
    ({ speakers = [] }) =>
      new Set(speakers.map((speaker) => speaker.id)).size === speakers.length ||
      "Each speaker can have only one name.",
  ),
);
export type Transcript = typeof Transcript.Type;
export const TranscriptionDevice = Schema.Struct({
  backend: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64)),
  name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
});
export type TranscriptionDevice = typeof TranscriptionDevice.Type;
export const PhaseProgress = Schema.Number.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 100 }),
);
export const transcriptExportFormats = ["txt", "srt", "vtt"] as const;
export const TranscriptExportFormat = Schema.Literals(transcriptExportFormats);
export type TranscriptExportFormat = typeof TranscriptExportFormat.Type;
export const speakerNamePlacements = ["turn", "line", "off"] as const;
export const SpeakerNamePlacement = Schema.Literals(speakerNamePlacements);
export type SpeakerNamePlacement = typeof SpeakerNamePlacement.Type;
export const TranscriptExportOptions = Schema.Struct({
  speakers: SpeakerNamePlacement,
  timestamps: Schema.Boolean,
});
export type TranscriptExportOptions = typeof TranscriptExportOptions.Type;
export const defaultTranscriptExportOptions: TranscriptExportOptions = {
  speakers: "turn",
  timestamps: false,
};
export const TranscriptExportQuery = Schema.Struct({
  speakers: Schema.optional(SpeakerNamePlacement),
  timestamps: Schema.optional(Schema.Literals(["true", "false"])),
  language: Schema.optional(TranslationLanguage),
  labels: Schema.optional(InterfaceLanguage),
});
export const TranscriptionJob = Schema.Struct({
  mediaId: MediaId,
  modelId: ModelId,
  speakerModelId: Schema.NullOr(SpeakerModelId),
  resultSpeakerModelId: Schema.NullOr(SpeakerModelId),
  status: Schema.Literals(transcriptionStates),
  phase: Schema.Literals(transcriptionPhases),
  phaseProgress: Schema.NullOr(PhaseProgress),
  transcript: Schema.NullOr(Transcript),
  revision: Count,
  resultRevision: Count,
  device: Schema.NullOr(TranscriptionDevice),
  speakerDevice: Schema.NullOr(TranscriptionDevice),
  resultDevice: Schema.NullOr(TranscriptionDevice),
  resultSpeakerDevice: Schema.NullOr(TranscriptionDevice),
  error: Schema.NullOr(Schema.String),
  cleanupError: Schema.NullOr(Schema.String),
  createdAt: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
  updatedAt: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
}).check(
  Schema.makeFilter(
    (job) =>
      job.status !== "completed" ||
      job.transcript !== null ||
      "Completed transcriptions contain a transcript.",
  ),
);
export type TranscriptionJob = typeof TranscriptionJob.Type;
export const TranscriptionStatus = Schema.NullOr(TranscriptionJob);
export const TranscriptionRetry = Schema.Struct({
  speakerModelId: Schema.optionalKey(Schema.NullOr(SpeakerModelId)),
});
export type TranscriptionRetry = typeof TranscriptionRetry.Type;

const Revision = Count;
const overlongWord = new RegExp(String.raw`\S{${maxWordCharacters + 1}}`, "u");
export const wordText = (maxLength: number) =>
  Schema.String.check(
    Schema.isMaxLength(maxLength),
    Schema.makeFilter(
      (text) =>
        !overlongWord.test(text) || `Words can have at most ${maxWordCharacters} characters.`,
    ),
  );
export const maxEditCharacters = 10000;
export const maxReplaceCharacters = 512;
export const PassageCorrection = Schema.Struct({
  firstWord: Count,
  wordCount: Count.check(Schema.isGreaterThan(0)),
  text: wordText(maxEditCharacters),
});
export type PassageCorrection = typeof PassageCorrection.Type;
export const PassageEdit = Schema.Struct({ revision: Revision, ...PassageCorrection.fields });
export type PassageEdit = typeof PassageEdit.Type;
export const maxTranscriptCorrections = 500;
export const TranscriptCorrection = Schema.Struct({
  revision: Revision,
  corrections: Schema.Array(PassageCorrection).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(maxTranscriptCorrections),
  ),
});
export type TranscriptCorrection = typeof TranscriptCorrection.Type;
export const TranscriptReplace = Schema.Struct({
  revision: Revision,
  find: wordText(maxReplaceCharacters).check(
    Schema.makeFilter((text) => text.trim().length > 0 || "Enter the text to find."),
  ),
  replacement: wordText(maxReplaceCharacters),
  speakers: Schema.optionalKey(Schema.Array(SpeakerId).check(Schema.isMinLength(1))),
});
export type TranscriptReplace = typeof TranscriptReplace.Type;
export const TranscriptRestore = Schema.Struct({ revision: Revision, target: Revision });
export type TranscriptRestore = typeof TranscriptRestore.Type;
export const TranscriptUndo = Schema.Struct({ revision: Revision, change: Revision });
export type TranscriptUndo = typeof TranscriptUndo.Type;
export const SpeakerAssignment = Schema.Struct({
  revision: Revision,
  firstWord: Count,
  wordCount: Count.check(Schema.isGreaterThan(0)),
  speaker: SpeakerId,
});
export type SpeakerAssignment = typeof SpeakerAssignment.Type;
export const SpeakerMerge = Schema.Struct({
  revision: Revision,
  speaker: SpeakerId,
  into: SpeakerId,
});
export type SpeakerMerge = typeof SpeakerMerge.Type;
const RequestedSpeakerName = Schema.String.check(
  Schema.makeFilter(
    (name) =>
      name.trim().length <= maxSpeakerNameCharacters ||
      `A speaker name can have at most ${maxSpeakerNameCharacters} characters.`,
  ),
  singleLine,
);
export const SpeakerRename = Schema.Struct({
  speaker: SpeakerId,
  name: RequestedSpeakerName,
  expectedName: Schema.optional(RequestedSpeakerName),
  expectedResultRevision: Schema.optional(Revision),
});
export type SpeakerRename = typeof SpeakerRename.Type;
export const transcriptChangeKinds = [
  "edit",
  "replace",
  "speaker",
  "dictionary",
  "correction",
  "restore",
] as const;
export const transcriptChangeSources = ["app", "mcp", "chat"] as const;
export type TranscriptChangeSource = (typeof transcriptChangeSources)[number];
const ChangeVersion = {
  revision: Revision.check(Schema.isGreaterThan(0)),
  source: Schema.Literals(transcriptChangeSources),
  createdAt: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
};
export const TranscriptEdit = Schema.Struct({
  kind: Schema.Literals(["edit", "replace", "speaker", "dictionary", "correction"]),
  replacementCount: Count,
  startMs: Schema.NullOr(Milliseconds),
  before: Schema.String,
  after: Schema.String,
  modelName: Schema.NullOr(Schema.String),
});
export type TranscriptEdit = typeof TranscriptEdit.Type;
export const TranscriptChange = Schema.Union([
  Schema.Struct({ ...ChangeVersion, ...TranscriptEdit.fields }),
  Schema.Struct({
    ...ChangeVersion,
    kind: Schema.Literal("restore"),
    restoredRevision: Revision,
    restored: Schema.NullOr(TranscriptEdit),
  }),
]);
export type TranscriptChange = typeof TranscriptChange.Type;
export const defaultHistoryPage = 20;
export const maxHistoryPage = 100;
const QueryCount = Schema.NumberFromString.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
export const TranscriptHistoryQuery = Schema.Struct({
  limit: Schema.optional(
    QueryCount.check(Schema.isBetween({ minimum: 1, maximum: maxHistoryPage })),
  ),
  offset: Schema.optional(QueryCount),
});
export const TranscriptHistory = Schema.Struct({
  changes: Schema.Array(TranscriptChange),
  total: Count,
});
export type TranscriptHistory = typeof TranscriptHistory.Type;
export const ChangeRevisionParam = Schema.NumberFromString.check(
  Schema.isInt(),
  Schema.isGreaterThan(0),
);
export const ChangePlace = Schema.Struct({
  startMs: Schema.NullOr(Milliseconds),
  before: Schema.String,
  after: Schema.String,
  speaker: Schema.NullOr(
    Schema.Struct({ before: Schema.NullOr(SpeakerId), after: Schema.NullOr(SpeakerId) }),
  ),
});
export type ChangePlace = typeof ChangePlace.Type;
export const ChangePlaces = Schema.Struct({ places: Schema.Array(ChangePlace) });
export type ChangePlaces = typeof ChangePlaces.Type;
