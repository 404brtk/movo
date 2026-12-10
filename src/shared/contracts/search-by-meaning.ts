import { Schema } from "effect";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const SearchByMeaningChoice = Schema.Struct({ enabled: Schema.Boolean });
export type SearchByMeaningChoice = typeof SearchByMeaningChoice.Type;

export const MeaningIndex = Schema.Struct({
  indexed: Count,
  total: Count,
  error: Schema.NullOr(Schema.String),
});
export type MeaningIndex = typeof MeaningIndex.Type;

export const SearchByMeaningStatus = Schema.Struct({
  ...SearchByMeaningChoice.fields,
  ...MeaningIndex.fields,
});
export type SearchByMeaningStatus = typeof SearchByMeaningStatus.Type;
