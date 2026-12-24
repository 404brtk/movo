import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { KeyPoint } from "../../shared/contracts/overview.ts";
import type { Transcript } from "../../shared/contracts/transcriptions.ts";
import { translationScopes, translationStates } from "../../shared/contracts/translations.ts";
import { translationLanguages } from "../../shared/contracts/languages.ts";
import { aiConnections } from "../ask/ask.schema.ts";
import { mediaItems } from "../media/media.schema.ts";
import { recordingChapters } from "../overview/overview.schema.ts";

export interface TranslatedSource {
  key: string;
  startMs: number;
  endMs: number;
  speaker?: number;
}

export const translations = sqliteTable(
  "transcript_translations",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    language: text("language", { enum: translationLanguages }).notNull(),
    sourceLanguage: text("source_language", { enum: translationLanguages }),
    attempt: text("attempt").notNull(),
    connectionId: text("connection_id").references(() => aiConnections.id, {
      onDelete: "set null",
    }),
    modelId: text("model_id").notNull(),
    modelName: text("model_name").notNull(),
    contextTokens: integer("context_tokens"),
    scope: text("scope", { enum: translationScopes }).notNull(),
    fresh: integer("fresh", { mode: "boolean" }).notNull(),
    status: text("status", { enum: translationStates }).notNull(),
    done: integer("done").notNull(),
    total: integer("total").notNull(),
    error: text("error"),
    queuedAt: integer("queued_at").notNull(),
    sourceRevision: integer("source_revision").notNull(),
    transcript: text("transcript", { mode: "json" }).$type<Transcript>(),
    revision: integer("revision").notNull().default(0),
    resultRevision: integer("result_revision").notNull().default(0),
    resultSourceRevision: integer("result_source_revision"),
    sources: text("sources", { mode: "json" }).$type<TranslatedSource[]>(),
    translatedAt: integer("translated_at"),
    translatedBy: text("translated_by"),
    summary: text("summary"),
    keyPoints: text("key_points", { mode: "json" }).$type<KeyPoint[]>(),
    summarySourceAt: integer("summary_source_at"),
    summaryError: text("summary_error"),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.language] }),
    index("translation_queue_order").on(table.status, table.queuedAt),
  ],
);

export const translationPassages = sqliteTable(
  "translation_passages",
  {
    mediaId: text("media_id").notNull(),
    language: text("language", { enum: translationLanguages }).notNull(),
    key: text("key").notNull(),
    text: text("text").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.language, table.key] }),
    foreignKey({
      columns: [table.mediaId, table.language],
      foreignColumns: [translations.mediaId, translations.language],
    }).onDelete("cascade"),
  ],
);

export const translationChapters = sqliteTable(
  "translation_chapters",
  {
    mediaId: text("media_id").notNull(),
    language: text("language", { enum: translationLanguages }).notNull(),
    chapterId: text("chapter_id")
      .notNull()
      .references(() => recordingChapters.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceTitle: text("source_title").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.mediaId, table.language, table.chapterId] }),
    foreignKey({
      columns: [table.mediaId, table.language],
      foreignColumns: [translations.mediaId, translations.language],
    }).onDelete("cascade"),
  ],
);

export const deletedTranslationRevisions = sqliteTable(
  "deleted_translation_revisions",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    language: text("language", { enum: translationLanguages }).notNull(),
    revision: integer("revision").notNull(),
  },
  (table) => [primaryKey({ columns: [table.mediaId, table.language] })],
);
