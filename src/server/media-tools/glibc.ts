import { Result, Schema } from "effect";

const ProcessReport = Schema.Struct({
  header: Schema.Struct({ glibcVersionRuntime: Schema.String }),
});

export function glibcVersion(): readonly [number, number] | null {
  if (process.platform !== "linux") return null;
  const report = Schema.decodeUnknownResult(ProcessReport)(process.report.getReport());
  if (Result.isFailure(report)) return null;
  const [major = 0, minor = 0] = report.success.header.glibcVersionRuntime.split(".").map(Number);
  return [major, minor];
}
