import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { openDatabase, type AppDatabase } from "../../../../src/server/db/database.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { OnboardingStatus } from "../../../../src/shared/contracts/onboarding.ts";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";

const config = { dataDirectory: tmpdir(), ffprobePath: "ffprobe" };
const request = (app: ReturnType<typeof createApp>, path: string, init?: RequestInit) =>
  Effect.promise(async () => app.request(`http://127.0.0.1:4310${path}`, init));
const decodeStatus = (response: Response) =>
  Effect.promise(async () => Schema.decodeUnknownSync(OnboardingStatus)(await response.json()));

const withDatabase = (path: string, run: (database: AppDatabase) => Effect.Effect<void>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        yield* run(yield* openDatabase(path));
      }),
    ),
  );

async function withTempDatabase(run: (directory: string, path: string) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), "movo-onboarding-"));
  try {
    await run(directory, join(directory, "app.sqlite"));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("onboarding state", () => {
  it("starts incomplete, persists completion across database reopens and serves uncached", () =>
    withTempDatabase(async (_directory, path) => {
      await withDatabase(path, (database) =>
        Effect.gen(function* () {
          const app = createApp(database, config);
          const initial = yield* request(app, "/api/onboarding");
          expect(initial.status).toBe(200);
          expect(initial.headers.get("cache-control")).toBe("no-store");
          expect(yield* decodeStatus(initial)).toEqual({ completed: false });

          const completed = yield* request(app, "/api/onboarding/complete", { method: "POST" });
          expect(completed.status).toBe(200);
          expect(yield* decodeStatus(completed)).toEqual({ completed: true });

          const repeat = yield* request(app, "/api/onboarding/complete", { method: "POST" });
          expect(repeat.status).toBe(200);
        }),
      );
      await withDatabase(path, (database) =>
        Effect.gen(function* () {
          const response = yield* request(createApp(database, config), "/api/onboarding");
          expect(response.status).toBe(200);
          expect(yield* decodeStatus(response)).toEqual({ completed: true });
        }),
      );
    }));

  it("reports a storage error when onboarding state cannot be read", () =>
    withDatabase(":memory:", (database) =>
      Effect.gen(function* () {
        database.$client.exec("drop table onboarding_state");
        const response = yield* request(createApp(database, config), "/api/onboarding");
        expect(response.status).toBe(500);
        expect(yield* Effect.promise(() => response.json())).toMatchObject({
          code: "onboardingStorage",
        });
      }),
    ));

  it.each([
    {
      name: "marks existing populated databases as completed during migration",
      seed: "insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at) values ('11111111-1111-4111-8111-111111111111', 'Existing', 'existing.wav', 'audio', 'audio/wav', 100, 1, 1)",
      expected: true,
    },
    {
      name: "keeps onboarding incomplete during migration when only a speaker model was saved",
      seed: "insert into model_settings (id, speaker_model_id, correct_with_ai, search_by_meaning) values (1, 'pyannote-wespeaker', 0, 0)",
      expected: false,
    },
  ])("$name", ({ seed, expected }) =>
    withTempDatabase(async (directory, path) => {
      const legacy = openLegacyDatabase(directory, path, 36);
      try {
        legacy.prepare(seed).run();
      } finally {
        legacy.close();
      }
      await withDatabase(path, (database) =>
        Effect.gen(function* () {
          const response = yield* request(createApp(database, config), "/api/onboarding");
          expect(response.status).toBe(200);
          expect(yield* decodeStatus(response)).toEqual({ completed: expected });
        }),
      );
    }),
  );
});
