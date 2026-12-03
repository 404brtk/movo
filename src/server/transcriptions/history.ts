import { and, count, desc, eq, gt, lt, sql } from "drizzle-orm";
import { Schema } from "effect";
import {
  TranscriptChange,
  TranscriptPatch,
  type ChangePlace,
  type ChangePlaces,
  type WordReplacement,
  type TranscriptHistory,
  type TranscriptWord,
} from "../../shared/contracts/transcriptions.ts";
import type { TranscriptVersion } from "../../shared/contracts/translations.ts";
import { changedRuns } from "../../shared/sequence-diff.ts";
import { invertPatch } from "../../shared/transcript-edits.ts";
import type { AppDatabase } from "../db/database.ts";
import { transcriptChanges, transcriptionJobs } from "./transcriptions.schema.ts";

type HistoryDatabase = Pick<AppDatabase, "select" | "insert" | "update" | "delete">;

const decodePatch = Schema.decodeUnknownSync(TranscriptPatch);
const decodeChange = Schema.decodeUnknownSync(TranscriptChange);
export interface HistoryScope {
  mediaId: string;
  version: TranscriptVersion;
}

const forMedia = (mediaId: string) => eq(transcriptChanges.mediaId, mediaId);
const forScope = ({ mediaId, version }: HistoryScope) =>
  and(forMedia(mediaId), eq(transcriptChanges.version, version));

export function recordChange(
  database: HistoryDatabase,
  change: Omit<typeof transcriptChanges.$inferInsert, "createdAt">,
) {
  database
    .insert(transcriptChanges)
    .values({ ...change, createdAt: Date.now() })
    .run();
}

export function clearHistory(database: HistoryDatabase, mediaId: string) {
  database.delete(transcriptChanges).where(forMedia(mediaId)).run();
}

export function clearVersionHistory(database: HistoryDatabase, scope: HistoryScope) {
  database.delete(transcriptChanges).where(forScope(scope)).run();
}

export function restartHistory(database: HistoryDatabase, mediaId: string) {
  clearVersionHistory(database, { mediaId, version: "original" });
  database
    .update(transcriptionJobs)
    .set({
      revision: sql`${transcriptionJobs.revision} + 1`,
      resultRevision: sql`${transcriptionJobs.revision} + 1`,
    })
    .where(eq(transcriptionJobs.mediaId, mediaId))
    .run();
}

export function patchesBackTo(database: HistoryDatabase, scope: HistoryScope, revision: number) {
  return database
    .select({ patch: transcriptChanges.patch })
    .from(transcriptChanges)
    .where(and(forScope(scope), gt(transcriptChanges.revision, revision)))
    .orderBy(desc(transcriptChanges.revision))
    .all()
    .map((change) => invertPatch(decodePatch(change.patch)));
}

const joinedText = (words: readonly { text: string }[] = []) =>
  words.map((word) => word.text).join(" ");

type ChangeRow = typeof transcriptChanges.$inferSelect;

const changeAt = (database: HistoryDatabase, scope: HistoryScope, revision: number) =>
  database
    .select()
    .from(transcriptChanges)
    .where(and(forScope(scope), eq(transcriptChanges.revision, revision)))
    .get();

export const hasVersion = (database: HistoryDatabase, scope: HistoryScope, revision: number) =>
  changeAt(database, scope, revision) !== undefined;

export const versionBefore = (database: HistoryDatabase, scope: HistoryScope, revision: number) =>
  database
    .select({ revision: transcriptChanges.revision })
    .from(transcriptChanges)
    .where(and(forScope(scope), lt(transcriptChanges.revision, revision)))
    .orderBy(desc(transcriptChanges.revision))
    .limit(1)
    .get()?.revision;

export function latestRestore(database: HistoryDatabase, scope: HistoryScope) {
  const latest = database
    .select()
    .from(transcriptChanges)
    .where(forScope(scope))
    .orderBy(desc(transcriptChanges.revision))
    .limit(1)
    .get();
  return latest?.kind === "restore"
    ? { revision: latest.revision, patch: decodePatch(latest.patch) }
    : undefined;
}

export function removeChange(database: HistoryDatabase, scope: HistoryScope, revision: number) {
  database
    .delete(transcriptChanges)
    .where(and(forScope(scope), eq(transcriptChanges.revision, revision)))
    .run();
}

function originalVersion(
  database: HistoryDatabase,
  scope: HistoryScope,
  revision: number,
): { revision: number; change: ChangeRow | undefined } {
  const change = changeAt(database, scope, revision);
  return change?.kind === "restore" && change.restoredRevision !== null
    ? originalVersion(database, scope, change.restoredRevision)
    : { revision, change };
}

const describePlace = (replacement?: WordReplacement) => ({
  startMs: (replacement?.removed[0] ?? replacement?.inserted[0])?.startMs ?? null,
  before: joinedText(replacement?.removed),
  after: joinedText(replacement?.inserted),
});

interface ChangedPlace {
  kind: string;
  firstWord: number;
  removed: TranscriptWord[];
  inserted: TranscriptWord[];
}

const texts = (words: readonly TranscriptWord[]) => words.map((word) => word.text);

function changedPlaces(patch: TranscriptPatch): WordReplacement[] {
  return patch.flatMap(({ firstWord, removed, inserted }) => {
    const places: ChangedPlace[] = [];
    const add = (
      kind: string,
      offset: number,
      removedWords: readonly TranscriptWord[],
      insertedWords: readonly TranscriptWord[],
    ) => {
      if (removedWords.length === 0 && insertedWords.length === 0) return;
      const place = places.at(-1);
      if (place?.kind === kind) {
        place.removed.push(...removedWords);
        place.inserted.push(...insertedWords);
      } else
        places.push({
          kind,
          firstWord: firstWord + offset,
          removed: [...removedWords],
          inserted: [...insertedWords],
        });
    };
    const end = {
      beforeStart: removed.length,
      beforeEnd: removed.length,
      afterStart: inserted.length,
      afterEnd: inserted.length,
    };
    let before = 0;
    let after = 0;
    for (const run of [...changedRuns(texts(removed), texts(inserted)), end]) {
      for (; before < run.beforeStart; before++, after++) {
        const removedWord = removed[before];
        const insertedWord = inserted[after];
        if (!removedWord || !insertedWord) break;
        add(
          removedWord.speaker === insertedWord.speaker
            ? "text"
            : `speaker ${removedWord.speaker} to ${insertedWord.speaker}`,
          before,
          [removedWord],
          [insertedWord],
        );
      }
      add(
        "text",
        run.beforeStart,
        removed.slice(run.beforeStart, run.beforeEnd),
        inserted.slice(run.afterStart, run.afterEnd),
      );
      before = run.beforeEnd;
      after = run.afterEnd;
    }
    return places.map(({ kind: _kind, ...place }) => place);
  });
}

const onlySpeaker = (words: readonly TranscriptWord[]) => {
  const speakers = new Set(words.map((word) => word.speaker ?? null));
  return speakers.size === 1 ? [...speakers][0] : undefined;
};

function describeChangedPlace(replacement: WordReplacement): ChangePlace {
  const before = onlySpeaker(replacement.removed);
  const after = onlySpeaker(replacement.inserted);
  return {
    ...describePlace(replacement),
    speaker:
      before === undefined || after === undefined || before === after ? null : { before, after },
  };
}

function describeEdit({ kind, patch, modelName }: ChangeRow) {
  const replacements = changedPlaces(decodePatch(patch));
  return {
    kind,
    replacementCount: replacements.length,
    modelName,
    ...describePlace(replacements[0]),
  };
}

export function changePlaces(
  database: HistoryDatabase,
  scope: HistoryScope,
  revision: number,
): ChangePlaces | undefined {
  const change = changeAt(database, scope, revision);
  return change && { places: changedPlaces(decodePatch(change.patch)).map(describeChangedPlace) };
}

function summarize(database: HistoryDatabase, row: ChangeRow): TranscriptChange {
  const version = { revision: row.revision, source: row.source, createdAt: row.createdAt };
  if (row.kind !== "restore" || row.restoredRevision === null)
    return decodeChange({ ...version, ...describeEdit(row) });
  const original = originalVersion(
    database,
    { mediaId: row.mediaId, version: row.version },
    row.restoredRevision,
  );
  return decodeChange({
    ...version,
    kind: row.kind,
    restoredRevision: original.revision,
    restored: original.change ? describeEdit(original.change) : null,
  });
}

export function listChanges(
  database: HistoryDatabase,
  scope: HistoryScope,
  page: { limit: number; offset: number },
): TranscriptHistory {
  return {
    changes: database
      .select()
      .from(transcriptChanges)
      .where(forScope(scope))
      .orderBy(desc(transcriptChanges.revision))
      .limit(page.limit)
      .offset(page.offset)
      .all()
      .map((row) => summarize(database, row)),
    total:
      database.select({ total: count() }).from(transcriptChanges).where(forScope(scope)).get()
        ?.total ?? 0,
  };
}
