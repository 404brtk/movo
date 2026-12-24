import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { openDatabase } from "../../../../src/server/db/database.ts";
import { createApp } from "../../../../src/server/http/app.ts";
import { OnboardingStatus } from "../../../../src/shared/contracts/onboarding.ts";
import { openLegacyDatabase } from "../../../helpers/legacy-database.ts";

const config = { dataDirectory: tmpdir(), ffprobePath: "ffprobe" };

describe("onboarding state", () => {
  it("starts incomplete, persists completion across database reopens and serves uncached", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-onboarding-"));
    const path = join(directory, "app.sqlite");
    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            const app = createApp(database, config);

            const initial = yield* Effect.promise(async () =>
              app.request("http://127.0.0.1:4310/api/onboarding"),
            );
            expect(initial.status).toBe(200);
            expect(initial.headers.get("cache-control")).toBe("no-store");
            expect(
              Schema.decodeUnknownSync(OnboardingStatus)(
                yield* Effect.promise(() => initial.json()),
              ),
            ).toEqual({ completed: false });

            const completed = yield* Effect.promise(async () =>
              app.request("http://127.0.0.1:4310/api/onboarding/complete", { method: "POST" }),
            );
            expect(completed.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(OnboardingStatus)(
                yield* Effect.promise(() => completed.json()),
              ),
            ).toEqual({ completed: true });

            const repeat = yield* Effect.promise(async () =>
              app.request("http://127.0.0.1:4310/api/onboarding/complete", { method: "POST" }),
            );
            expect(repeat.status).toBe(200);
          }),
        ),
      );

      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            const response = yield* Effect.promise(async () =>
              createApp(database, config).request("http://127.0.0.1:4310/api/onboarding"),
            );
            expect(response.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(OnboardingStatus)(
                yield* Effect.promise(() => response.json()),
              ),
            ).toEqual({ completed: true });
          }),
        ),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports a storage error when onboarding state cannot be read", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const database = yield* openDatabase(":memory:");
          database.$client.exec("drop table onboarding_state");
          const response = yield* Effect.promise(async () =>
            createApp(database, config).request("http://127.0.0.1:4310/api/onboarding"),
          );
          expect(response.status).toBe(500);
          expect(yield* Effect.promise(() => response.json())).toMatchObject({
            code: "onboardingStorage",
          });
        }),
      ),
    );
  });

  it("marks existing populated databases as completed during migration", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-onboarding-migration-"));
    const path = join(directory, "app.sqlite");
    try {
      const legacy = openLegacyDatabase(directory, path, 36);
      try {
        legacy
          .prepare(
            "insert into media_items (id, title, original_name, kind, content_type, byte_size, duration_seconds, imported_at) values ('11111111-1111-4111-8111-111111111111', 'Existing', 'existing.wav', 'audio', 'audio/wav', 100, 1, 1)",
          )
          .run();
      } finally {
        legacy.close();
      }
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            const response = yield* Effect.promise(async () =>
              createApp(database, config).request("http://127.0.0.1:4310/api/onboarding"),
            );
            expect(response.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(OnboardingStatus)(
                yield* Effect.promise(() => response.json()),
              ),
            ).toEqual({ completed: true });
          }),
        ),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps onboarding incomplete during migration when only a speaker model was saved", async () => {
    const directory = mkdtempSync(join(tmpdir(), "movo-onboarding-speaker-migration-"));
    const path = join(directory, "app.sqlite");
    try {
      const legacy = openLegacyDatabase(directory, path, 36);
      try {
        legacy
          .prepare(
            "insert into model_settings (id, speaker_model_id, correct_with_ai, search_by_meaning) values (1, 'pyannote-wespeaker', 0, 0)",
          )
          .run();
      } finally {
        legacy.close();
      }
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const database = yield* openDatabase(path);
            const response = yield* Effect.promise(async () =>
              createApp(database, config).request("http://127.0.0.1:4310/api/onboarding"),
            );
            expect(response.status).toBe(200);
            expect(
              Schema.decodeUnknownSync(OnboardingStatus)(
                yield* Effect.promise(() => response.json()),
              ),
            ).toEqual({ completed: false });
          }),
        ),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
