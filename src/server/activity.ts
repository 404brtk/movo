import { count, inArray } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { Activity } from "../shared/contracts/activity.ts";
import { transcriptCorrections } from "./corrections/corrections.schema.ts";
import type { AppDatabase } from "./db/database.ts";
import { downloadJobs } from "./downloads/downloads.schema.ts";
import { transcriptionJobs } from "./transcriptions/transcriptions.schema.ts";
import { translations } from "./translations/translations.schema.ts";

const activeStates = ["queued", "running"] as const;

function countActive(database: AppDatabase, table: SQLiteTable & { status: SQLiteColumn }) {
  return (
    database
      .select({ total: count() })
      .from(table)
      .where(inArray(table.status, [...activeStates]))
      .get()?.total ?? 0
  );
}

export function readActivity(database: AppDatabase): Activity {
  return {
    transcriptions: countActive(database, transcriptionJobs),
    downloads: countActive(database, downloadJobs),
    translations: countActive(database, translations),
    corrections: countActive(database, transcriptCorrections),
  };
}
