import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { correctionStates } from "../../shared/contracts/corrections.ts";
import { aiConnections } from "../ask/ask.schema.ts";
import { mediaItems } from "../media/media.schema.ts";

export const transcriptCorrections = sqliteTable(
  "transcript_corrections",
  {
    attempt: text("attempt").primaryKey(),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    status: text("status", { enum: correctionStates }).notNull(),
    connectionId: text("connection_id").references(() => aiConnections.id, {
      onDelete: "set null",
    }),
    modelId: text("model_id"),
    modelName: text("model_name"),
    notes: text("notes"),
    contextTokens: integer("context_tokens"),
    done: integer("done").notNull(),
    total: integer("total").notNull(),
    error: text("error"),
    queuedAt: integer("queued_at").notNull(),
    resultRevision: integer("result_revision"),
    correctedCount: integer("corrected_count"),
  },
  (table) => [
    index("correction_queue_order").on(table.status, table.queuedAt),
    index("correction_attempts").on(table.mediaId, table.queuedAt),
  ],
);

export const correctionPassages = sqliteTable(
  "correction_passages",
  {
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    text: text("text").notNull(),
  },
  (table) => [primaryKey({ columns: [table.mediaId, table.key] })],
);
