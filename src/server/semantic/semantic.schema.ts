import { blob, foreignKey, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { translationLanguages } from "../../shared/contracts/languages.ts";
import { mediaItems } from "../media/media.schema.ts";
import { translations } from "../translations/translations.schema.ts";

export const semanticSources = sqliteTable(
  "semantic_sources",
  {
    id: integer("id").primaryKey(),
    mediaId: text("media_id")
      .notNull()
      .references(() => mediaItems.id, { onDelete: "cascade" }),
    language: text("language", { enum: translationLanguages }),
    revision: integer("revision").notNull(),
    title: text("title").notNull(),
    recipe: text("recipe").notNull(),
  },
  (table) => [
    index("semantic_sources_media").on(table.mediaId, table.language),
    foreignKey({
      columns: [table.mediaId, table.language],
      foreignColumns: [translations.mediaId, translations.language],
    }).onDelete("cascade"),
  ],
);

export const semanticWindows = sqliteTable(
  "semantic_windows",
  {
    id: integer("id").primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => semanticSources.id, { onDelete: "cascade" }),
    startMs: integer("start_ms").notNull(),
    text: text("text").notNull(),
    vector: blob("vector", { mode: "buffer" }).notNull(),
  },
  (table) => [index("semantic_windows_source").on(table.sourceId)],
);
