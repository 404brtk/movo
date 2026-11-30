import { eq } from "drizzle-orm";
import type { AppDatabase } from "../db/database.ts";
import { aiConnections } from "./ask.schema.ts";

export const findConnection = (database: AppDatabase, id: string) =>
  database.select().from(aiConnections).where(eq(aiConnections.id, id)).get();
