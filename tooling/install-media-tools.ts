import { dirname, isAbsolute } from "node:path";
import { setTimeout } from "node:timers/promises";
import { Effect } from "effect";
import type { MediaError } from "../src/server/media/error.ts";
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

let failure: MediaError | undefined;
const withoutSystemTools = {
  environment: { PATH: "" },
  onInstallationError(error: MediaError) {
    failure = error;
  },
};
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
    const attempts = 3;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      let status = await Effect.runPromise(tools.install());
      while (activeInstallationPhases.includes(status.installation.phase)) {
        await setTimeout(500);
        status = await Effect.runPromise(tools.status());
      }
      const { phase, error, downloadedBytes } = status.installation;
      if (phase !== "failed") break;
      const detail = `${name} attempt ${attempt}/${attempts} failed after ${downloadedBytes} bytes: ${error}`;
      if (attempt === attempts || !isTransient(failure))
        throw new Error(detail, { cause: failure });
      console.error(detail, failure);
      await setTimeout(1000 * attempt);
    }
    console.log(dirname(await Effect.runPromise(tools.resolve(name))));
  } finally {
    await Effect.runPromise(tools.close());
  }
}

function isTransient(error: MediaError | undefined) {
  if (error?.code === "fileHttp")
    return [408, 429, 500, 502, 503, 504].includes(Number(error.parameters?.status));
  for (let cause = error?.cause; cause instanceof Error; cause = cause.cause) {
    if (
      "code" in cause &&
      [
        "EAI_AGAIN",
        "ECONNRESET",
        "ETIMEDOUT",
        "UND_ERR_SOCKET",
        "UND_ERR_CONNECT_TIMEOUT",
        "UND_ERR_HEADERS_TIMEOUT",
        "UND_ERR_BODY_TIMEOUT",
      ].includes(String(cause.code))
    )
      return true;
  }
  return false;
}
