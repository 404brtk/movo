import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { expect, it, onTestFinished } from "vitest";
import { createApp } from "../../../../src/server/http/app.ts";
import { MediaError } from "../../../../src/server/media/error.ts";
import { createSemanticSearch } from "../../../../src/server/semantic/semantic-search.ts";
import { openTestDatabase } from "../../../helpers/test-database.ts";

it("reads and changes the search by meaning choice, starting the model download", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-meaning-http-"));
  const { database, close } = await openTestDatabase(directory);
  onTestFinished(async () => {
    await close();
    await rm(directory, { recursive: true, force: true });
  });
  const installed: string[] = [];
  let installFails = false;
  const searchByMeaning = createSemanticSearch(database, {
    resolve: () => Effect.fail(new MediaError("unavailable", "Not installed.")),
    install: (id) =>
      installFails
        ? Effect.fail(new MediaError("unavailable", "The cached model needs repair."))
        : Effect.sync(() => {
            installed.push(id);
          }),
  });
  const app = createApp(database, { dataDirectory: directory }, undefined, { searchByMeaning });
  const choose = (body: string) =>
    app.request("http://localhost/api/search-by-meaning", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body,
    });

  const initial = await app.request("http://localhost/api/search-by-meaning");
  expect(initial.headers.get("cache-control")).toBe("no-store");
  expect(await initial.json()).toEqual({ enabled: false, indexed: 0, total: 0, error: null });

  const on = await choose(JSON.stringify({ enabled: true }));
  expect(on.status).toBe(200);
  expect(await on.json()).toEqual({ enabled: true, indexed: 0, total: 0, error: null });
  expect(installed).toEqual(["multilingual-e5-small-int8"]);

  for (const body of ["{", JSON.stringify({}), JSON.stringify({ enabled: "yes" })]) {
    const rejected = await choose(body);
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: "Choose whether to search by meaning." });
  }
  expect((await choose(JSON.stringify({ enabled: true, pad: "x".repeat(5000) }))).status).toBe(413);

  expect(await (await choose(JSON.stringify({ enabled: false }))).json()).toMatchObject({
    enabled: false,
  });
  installFails = true;
  const broken = await choose(JSON.stringify({ enabled: true }));
  expect(broken.status).toBe(503);
  expect(await broken.json()).toEqual({ error: "The cached model needs repair." });
  expect(await (await app.request("http://localhost/api/search-by-meaning")).json()).toMatchObject({
    enabled: false,
  });
});
