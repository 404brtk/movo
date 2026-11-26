import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import {
  translationLanguages,
  translationStates,
  type TranslationResult,
} from "../../shared/contracts/translations.ts";
import { aiConnections } from "../ask/ask.schema.ts";
import { mediaItems } from "../media/media.schema.ts";

export const translations = sqliteTable(
  "transcript_translations",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    language: text("language", { enum: translationLanguages }).notNull(),
    sourceLanguage: text("source_language", { enum: translationLanguages }),
    revision: integer("revision").notNull(),
    attempt: text("attempt").notNull(),
    connectionId: text("connection_id").references(() => aiConnections.id, {
      onDelete: "set null",
    }),
    modelId: text("model_id").notNull(),
    contextTokens: integer("context_tokens"),
    status: text("status", { enum: translationStates }).notNull(),
    done: integer("done").notNull(),
    total: integer("total").notNull(),
    error: text("error"),
    resultRevision: integer("result_revision"),
    result: text("result", { mode: "json" }).$type<TranslationResult>(),
    queuedAt: integer("queued_at").notNull(),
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
