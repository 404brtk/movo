import { Schema } from "effect";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const correctionStates = [
  "queued",
  "running",
  "completed",
  "failed",
  "interrupted",
  "cancelled",
] as const;
export type CorrectionState = (typeof correctionStates)[number];

export const maxCorrectionNotes = 500;
export const CorrectionNotes = Schema.String.check(
  Schema.isMaxLength(maxCorrectionNotes),
  Schema.makeFilter((notes) => notes.trim().length > 0 || "Write the notes or leave them out."),
);

export const CorrectionAttempt = Schema.String.check(Schema.isUUID(4));
export const CorrectionAttemptRequest = Schema.Struct({ attempt: CorrectionAttempt });

export const CorrectionStatus = Schema.Struct({
  status: Schema.Literals(correctionStates),
  attempt: Schema.String,
  modelName: Schema.NullOr(Schema.String),
  notes: Schema.NullOr(Schema.String),
  done: Count,
  total: Count,
  error: Schema.NullOr(Schema.String),
  noModel: Schema.Boolean,
  correctedCount: Schema.NullOr(Count),
  resultRevision: Schema.NullOr(Count),
});
export type CorrectionStatus = typeof CorrectionStatus.Type;
export const CorrectionView = Schema.NullOr(CorrectionStatus);
export const CorrectionStart = Schema.Struct({
  ...CorrectionStatus.fields,
  started: Schema.Boolean,
});

export const correctionActive = ({ status }: Pick<CorrectionStatus, "status">) =>
  status === "queued" || status === "running";
