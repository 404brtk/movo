import { expect, it } from "vitest";
import { summaryOutdated } from "../../../../src/server/mcp/server.ts";

const fresh = { stale: null };
const changed = { stale: { reason: "changed" as const, places: 2 } };
const translations = [
  { language: "en" as const, stale: { passages: 0, summary: true, chapters: 0 } },
  { language: "de" as const, stale: null },
];

it("reports the summary outdated when the transcript changed after it", () => {
  expect(summaryOutdated(changed, [], undefined)).toBe(true);
  expect(summaryOutdated(fresh, translations, undefined)).toBe(false);
});

it("reports a translated summary outdated only when the original summary changed after it", () => {
  expect(summaryOutdated(fresh, translations, "en")).toBe(true);
  expect(summaryOutdated(fresh, translations, "de")).toBe(false);
  expect(summaryOutdated(changed, translations, "de")).toBe(true);
});
