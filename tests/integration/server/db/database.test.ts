import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../../../src/server/db/database.ts";

describe("SQLite connection", () => {
  it("persists records, rolls back failed transactions and closes scoped connections", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-database-"));
    const path = join(directory, "test.sqlite");
    try {
      const client = await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            database.run(sql`create table fixture (name text not null)`);
            database.run(sql`insert into fixture (name) values (${"persisted"})`);
            expect(() =>
              database.transaction((transaction) => {
                transaction.run(sql`insert into fixture (name) values (${"rolled back"})`);
                throw new Error("Abort transaction");
              }),
            ).toThrow("Abort transaction");
            expect(database.all(sql`select name from fixture`)).toEqual([{ name: "persisted" }]);
            expect(database.$client.pragma("foreign_keys", { simple: true })).toBe(1);
            expect(database.$client.pragma("journal_mode", { simple: true })).toBe("wal");
            expect(database.$client.pragma("secure_delete", { simple: true })).toBe(1);
            return database.$client;
          }),
        ),
      );
      expect(client.open).toBe(false);

      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            expect(database.all(sql`select name from fixture`)).toEqual([{ name: "persisted" }]);
          }),
        ),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("zeroes deleted row bytes on disk after checkpointing and closing", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-secure-delete-"));
    const path = join(directory, "test.sqlite");
    const token = Buffer.from("movo-secure-delete-token-7a4f2e9c1b6d8035", "utf8");
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            database.run(
              sql`create table secret_fixture (id integer primary key, secret text not null)`,
            );
            database.run(
              sql`insert into secret_fixture (id, secret) values (1, ${token.toString("utf8")})`,
            );
            database.$client.pragma("wal_checkpoint(TRUNCATE)");
            expect(readFileSync(path).includes(token)).toBe(true);
            database.run(sql`delete from secret_fixture where id = 1`);
            database.$client.pragma("wal_checkpoint(TRUNCATE)");
          }),
        ),
      );
      expect(readFileSync(path).includes(token)).toBe(false);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("surfaces an inaccessible database path", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-missing-database-"));
    try {
      await expect(
        Effect.runPromise(
          Effect.scoped(openDatabase(join(directory, "missing", "database.sqlite"))),
        ),
      ).rejects.toThrow(/Could not open SQLite database/u);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
