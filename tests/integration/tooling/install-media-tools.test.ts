import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";

it("reports network failures on stderr and stops after three installer attempts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "movo-installer-"));
  let requests = 0;
  const server = createServer((request) => {
    requests++;
    request.socket.destroy();
  });
  try {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing installer test port");
    const redirect = `const original = fetch; globalThis.fetch = (_, options) => original("http://127.0.0.1:${address.port}", options);`;
    await expect(
      promisify(execFile)(
        process.execPath,
        [
          "--import",
          `data:text/javascript,${encodeURIComponent(redirect)}`,
          "tooling/install-media-tools.ts",
          directory,
          "--yt-dlp",
        ],
        { timeout: 15000 },
      ),
    ).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringMatching(/(UND_ERR_SOCKET|ECONNRESET).*ytdlp attempt 3\/3 failed/su),
    });
    expect(requests).toBe(3);
  } finally {
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
