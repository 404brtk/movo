import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it.each([
  { scenario: "socket reset", status: 0, attempts: 3, diagnostic: /UND_ERR_SOCKET|ECONNRESET/u },
  { scenario: "temporary outage", status: 503, attempts: 3, diagnostic: /HTTP 503/u },
  { scenario: "missing artifact", status: 404, attempts: 1, diagnostic: /HTTP 404/u },
  { scenario: "invalid download", status: 200, attempts: 1, diagnostic: /integrity/u },
])("reports $scenario and makes $attempts request(s)", async ({ status, attempts, diagnostic }) => {
  const directory = await mkdtemp(join(tmpdir(), "movo-installer-"));
  let requests = 0;
  const server = createServer((request, response) => {
    requests++;
    if (status === 0) request.socket.destroy();
    else response.writeHead(status).end("invalid download");
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing installer test port");
    const redirect = `const original = fetch; globalThis.fetch = (_, options) => original("http://127.0.0.1:${address.port}", options);`;
    const result = promisify(execFile)(
      process.execPath,
      [
        "--import",
        `data:text/javascript,${encodeURIComponent(redirect)}`,
        "tooling/install-media-tools.ts",
        directory,
        "--yt-dlp",
      ],
      { timeout: 15000 },
    );
    await expect(result).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringMatching(diagnostic),
    });
    await expect(result).rejects.toMatchObject({
      stderr: expect.stringContaining(`ytdlp attempt ${attempts}/3 failed`),
    });
    expect(requests).toBe(attempts);
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
