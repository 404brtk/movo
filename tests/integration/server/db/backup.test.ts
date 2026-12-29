import Database from "better-sqlite3";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, it, onTestFinished } from "vitest";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";
import { openTestDatabase } from "../../../helpers/test-database.ts";

let directory: string;
let path: string;
let backup: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "movo-backup-"));
  path = join(directory, "app.sqlite");
  backup = `${path}.backup`;
  onTestFinished(() =>
    rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }),
  );
});

function insertRecording(client: Database.Database, id: string) {
  client
    .prepare(
      `insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at)
        values (?, 'Existing', 'existing.wav', 'audio', 'audio/wav', 100, 1, 1)`,
    )
    .run(id);
}

function query(file: string, statement: string) {
  const client = new Database(file, { readonly: true });
  try {
    return client.prepare(statement).pluck().all();
  } finally {
    client.close();
  }
}

const recordings = "select id from media_items order by id";
const appliedMigrations = "select count(*) from __drizzle_migrations";

async function migrateLibrary() {
  const { close } = await openTestDatabase(directory);
  await close();
}

it("backs up an existing library once before its pending migrations, including uncheckpointed changes", async () => {
  const legacy = openLegacyDatabase(directory, path, 36);
  try {
    legacy.pragma("journal_mode = WAL");
    legacy.pragma("wal_autocheckpoint = 0");
    insertRecording(legacy, "in-wal");
    expect(existsSync(`${path}-wal`)).toBe(true);
    await migrateLibrary();
  } finally {
    legacy.close();
  }
  expect(query(backup, recordings)).toEqual(["in-wal"]);
  expect(query(backup, appliedMigrations)).toEqual([37]);
  expect(query(path, recordings)).toEqual(["in-wal"]);

  const saved = readFileSync(backup);
  await migrateLibrary();
  expect(readFileSync(backup).equals(saved)).toBe(true);
  expect(readdirSync(directory).filter((name) => name.startsWith("app.sqlite.backup"))).toEqual([
    "app.sqlite.backup",
  ]);
});

it("does not back up a new library", async () => {
  await migrateLibrary();
  expect(existsSync(backup)).toBe(false);
});

it("stops before migrating and keeps the earlier backup when the snapshot is not valid", async () => {
  const legacy = openLegacyDatabase(directory, path, 37);
  try {
    legacy.pragma("foreign_keys = OFF");
    legacy.exec(
      "insert into transcription_jobs (media_id, model_id, status, phase, created_at, updated_at) values ('missing', 'parakeet-ultra-q8', 'queued', 'queued', 1, 1)",
    );
  } finally {
    legacy.close();
  }
  writeFileSync(backup, "earlier backup");
  writeFileSync(`${backup}.tmp`, "left by an interrupted backup");

  await expect(migrateLibrary()).rejects.toMatchObject({
    cause: { message: expect.stringContaining("Could not back up the library") },
  });
  expect(query(path, appliedMigrations)).toEqual([38]);
  expect(readFileSync(backup, "utf8")).toBe("earlier backup");
  expect(existsSync(`${backup}.tmp`)).toBe(false);
});

const unprivilegedUnixUser = Boolean(process.getuid?.());

it.runIf(unprivilegedUnixUser)(
  "stops before migrating when the directory of the new backup cannot be flushed",
  async () => {
    const legacy = openLegacyDatabase(directory, path, 37);
    try {
      insertRecording(legacy, "existing");
    } finally {
      legacy.close();
    }
    writeFileSync(backup, "earlier backup");
    chmodSync(directory, 0o300);
    try {
      await expect(migrateLibrary()).rejects.toMatchObject({
        cause: { message: expect.stringContaining("Saved the library backup") },
      });
    } finally {
      chmodSync(directory, 0o700);
    }
    expect(query(path, appliedMigrations)).toEqual([38]);
    expect(query(backup, recordings)).toEqual(["existing"]);
  },
);

it("refreshes a restorable backup when a failed migration is retried", async () => {
  const legacy = openLegacyDatabase(directory, path, 37);
  try {
    insertRecording(legacy, "existing");
    legacy.exec("alter table transcription_jobs add column result_model_id text");
  } finally {
    legacy.close();
  }
  await expect(migrateLibrary()).rejects.toThrow("Could not open SQLite database");
  expect(query(backup, recordings)).toEqual(["existing"]);
  const older = new Database(path);
  try {
    insertRecording(older, "saved between attempts");
  } finally {
    older.close();
  }
  await expect(migrateLibrary()).rejects.toThrow("Could not open SQLite database");
  expect(query(backup, recordings)).toEqual(["existing", "saved between attempts"]);
  expect(query(backup, appliedMigrations)).toEqual([38]);
  expect(query(path, appliedMigrations)).toEqual([38]);
});
