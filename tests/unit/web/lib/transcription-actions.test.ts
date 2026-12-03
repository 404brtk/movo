import { expect, it } from "vitest";
import type { TranscriptChange } from "../../../../src/shared/contracts/transcriptions.ts";
import { editNote } from "../../../../src/web/lib/transcription-actions.ts";

const change = (kind: "edit" | "correction"): TranscriptChange => ({
  revision: 1,
  source: "app",
  createdAt: 1,
  kind,
  replacementCount: 1,
  startMs: 0,
  before: "a",
  after: "b",
  modelName: null,
});

it("names an AI correction apart from edits and stays unsure while history is partly loaded", () => {
  const restore: TranscriptChange = {
    revision: 3,
    source: "app",
    createdAt: 1,
    kind: "restore",
    restoredRevision: 1,
    restored: null,
  };
  expect(editNote([change("correction")], true)).toBe("corrected with AI");
  expect(editNote([change("correction")], false)).toBe("edited and corrected with AI");
  expect(editNote([change("edit"), change("correction")], true)).toBe(
    "edited and corrected with AI",
  );
  expect(editNote([change("edit")], true)).toBe("edited");
  expect(editNote([restore, change("correction")], true)).toBe("edited");
});
