import { dirname, isAbsolute } from "node:path";
import { setTimeout } from "node:timers/promises";
import { Effect } from "effect";
import type { createManagedTools, ToolsStatus } from "../src/server/media-tools/managed.ts";
import { createMediaTools } from "../src/server/media-tools/tools.ts";
import { createYtdlp } from "../src/server/media-tools/ytdlp.ts";
import { activeInstallationPhases } from "../src/shared/contracts/media-tools.ts";

const [dataDirectory] = process.argv.slice(2);
if (!dataDirectory || !isAbsolute(dataDirectory)) {
  throw new Error(
    "Usage: node tooling/install-media-tools.ts <absolute data directory> [--yt-dlp]",
  );
}

const withoutSystemTools = { environment: { PATH: "" } };
if (process.argv.includes("--yt-dlp")) {
  await install(createYtdlp({ dataDirectory }, withoutSystemTools), "ytdlp");
} else {
  await install(createMediaTools({ dataDirectory }, withoutSystemTools), "ffmpeg");
}

async function install<Name extends string, Status extends ToolsStatus<Name>>(
  tools: ReturnType<typeof createManagedTools<Name, Status>>,
  name: Name,
) {
  try {
    let status = await Effect.runPromise(tools.install());
    while (activeInstallationPhases.includes(status.installation.phase)) {
      await setTimeout(500);
      status = await Effect.runPromise(tools.status());
    }
    if (status.installation.error) {
      throw new Error(status.installation.error);
    }
    console.log(dirname(await Effect.runPromise(tools.resolve(name))));
  } finally {
    await Effect.runPromise(tools.close());
  }
}
