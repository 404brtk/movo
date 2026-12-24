import { once } from "node:events";
import { serve } from "@hono/node-server";
import { Effect } from "effect";
import type { createApp } from "../../src/server/http/app.ts";

export const serveBrowserApp = (
  app: ReturnType<typeof createApp>,
  { onboardingCompleted = true } = {},
) =>
  Effect.gen(function* () {
    if (onboardingCompleted) {
      const response = yield* Effect.promise(async () =>
        app.request("http://127.0.0.1/api/onboarding/complete", { method: "POST" }),
      );
      if (!response.ok) throw new Error("Could not complete test onboarding.");
    }
    const server = yield* Effect.acquireRelease(
      Effect.sync(() => serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 })),
      (instance) =>
        Effect.promise(
          () =>
            new Promise<void>((resolveClose, reject) => {
              instance.close((error) => (error ? reject(error) : resolveClose()));
              if ("closeAllConnections" in instance) instance.closeAllConnections();
            }),
        ),
    );
    yield* Effect.promise(() => once(server, "listening"));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address.");
    return `http://127.0.0.1:${address.port}`;
  });
