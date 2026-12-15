import { Schema } from "effect";

const Count = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));

export const Activity = Schema.Struct({
  transcriptions: Count,
  downloads: Count,
  translations: Count,
  corrections: Count,
});
export type Activity = typeof Activity.Type;
