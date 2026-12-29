import Database from "better-sqlite3";
import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { Effect } from "effect";
import { backUpBeforeMigration } from "./backup.ts";

export function openDatabase(path: string) {
  return Effect.acquireRelease(
    Effect.try({
      try: () => {
        const client = new Database(path);
        try {
          client.pragma("journal_mode = WAL");
          client.pragma("foreign_keys = ON");
          client.pragma("secure_delete = ON");
          const database = drizzle({ client });
          const migrationsFolder = resolve("migrations");
          backUpBeforeMigration(client, path, migrationsFolder);
          migrate(database, { migrationsFolder });
          return database;
        } catch (error) {
          client.close();
          throw error;
        }
      },
      catch: (cause) => new Error(`Could not open SQLite database: ${path}`, { cause }),
    }),
    (database) => Effect.sync(() => database.$client.close()),
  );
}

export type AppDatabase = Effect.Success<ReturnType<typeof openDatabase>>;
