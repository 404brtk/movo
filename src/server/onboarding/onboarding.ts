import { Effect } from "effect";
import type { OnboardingStatus } from "../../shared/contracts/onboarding.ts";
import type { AppDatabase } from "../db/database.ts";
import { MediaError } from "../media/error.ts";
import { onboardingState } from "./onboarding.schema.ts";

const storage = <A>(operation: () => A) =>
  Effect.try({
    try: operation,
    catch: (cause) => MediaError.fromCode("storage", "onboardingStorage", cause),
  });

export function createOnboarding(database: Pick<AppDatabase, "select" | "insert">) {
  return {
    status: (): Effect.Effect<OnboardingStatus, MediaError> =>
      storage(() => ({
        completed: database.select().from(onboardingState).get()?.completed ?? false,
      })),
    complete: (): Effect.Effect<OnboardingStatus, MediaError> =>
      storage(() => {
        database
          .insert(onboardingState)
          .values({ id: 1, completed: true })
          .onConflictDoUpdate({ target: onboardingState.id, set: { completed: true } })
          .run();
        return { completed: true };
      }),
  };
}

export type Onboarding = ReturnType<typeof createOnboarding>;
