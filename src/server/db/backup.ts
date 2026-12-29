import Database from "better-sqlite3";
import { closeSync, fsyncSync, openSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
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
      flushToDisk(temporary, "r+");
      renameSync(temporary, backup);
    } catch (error) {
      rmSync(temporary, { force: true });
      throw error;
    }
  } catch (cause) {
    throw new Error(
      `Could not back up the library to ${backup}, so its database was not updated. Any earlier backup was kept.`,
      { cause },
    );
  }
  try {
    flushBackupRename(backup);
  } catch (cause) {
    throw new Error(
      `Saved the library backup to ${backup}, but could not flush it to disk, so the database was not updated.`,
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
    .prepare<[], { createdAt: unknown }>(
      "SELECT created_at AS createdAt FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1",
    )
    .get();
  if (!lastApplied) return false;
  const lastTimestamp = Number(lastApplied.createdAt);
  if (!lastTimestamp) throw new Error("The database has an unreadable migration history.");
  return readMigrationFiles({ migrationsFolder }).some(
    (migration) => migration.folderMillis > lastTimestamp,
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

function flushBackupRename(backup: string) {
  if (process.platform === "win32") {
    flushToDisk(backup, "r+");
    return;
  }
  try {
    flushToDisk(dirname(backup), "r");
  } catch (error) {
    if (!isDirectoryFlushUnsupported(error)) throw error;
  }
}

function isDirectoryFlushUnsupported(error: unknown) {
  return (
    error instanceof Error &&
    "syscall" in error &&
    error.syscall === "fsync" &&
    "code" in error &&
    (error.code === "EINVAL" || error.code === "ENOTSUP" || error.code === "EOPNOTSUPP")
  );
}

function flushToDisk(path: string, flags: "r" | "r+") {
  const file = openSync(path, flags);
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}
