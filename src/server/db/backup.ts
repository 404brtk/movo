import Database from "better-sqlite3";
import { closeSync, fsyncSync, openSync, renameSync, rmSync } from "node:fs";
import { readMigrationFiles } from "drizzle-orm/migrator";

export function backUpBeforeMigration(
  client: Database.Database,
  path: string,
  migrationsFolder: string,
) {
  if (!hasPendingMigrations(client, migrationsFolder)) return;
  const backup = `${path}.backup`;
  const temporary = `${backup}.tmp`;
  try {
    rmSync(temporary, { force: true });
    try {
      client.prepare("VACUUM INTO ?").run(temporary);
      validateSnapshot(temporary);
      flushToDisk(temporary);
      renameSync(temporary, backup);
    } finally {
      rmSync(temporary, { force: true });
    }
  } catch (cause) {
    throw new Error(
      `Could not back up the library to ${backup}, so its database was not updated. Any earlier backup was kept.`,
      { cause },
    );
  }
}

function hasPendingMigrations(client: Database.Database, migrationsFolder: string) {
  const migrationsTable = client
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();
  if (!migrationsTable) return false;
  const lastApplied = client
    .prepare<[], number | null>("SELECT max(created_at) FROM __drizzle_migrations")
    .pluck()
    .get();
  if (typeof lastApplied !== "number") return false;
  return readMigrationFiles({ migrationsFolder }).some(
    (migration) => migration.folderMillis > lastApplied,
  );
}

function validateSnapshot(path: string) {
  const snapshot = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const integrity = snapshot.pragma("integrity_check(1)", { simple: true });
    if (integrity !== "ok") throw new Error(`The database is damaged: ${String(integrity)}`);
    if (snapshot.prepare("PRAGMA foreign_key_check").get())
      throw new Error("The database contains records that refer to missing records.");
  } finally {
    snapshot.close();
  }
}

function flushToDisk(path: string) {
  const file = openSync(path, "r+");
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}
