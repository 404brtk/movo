import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readPort, readServerConfig } from "../../../src/server/config.ts";

describe("server configuration", () => {
  it("uses a local data directory and a nonprivileged default port", () => {
    expect(readServerConfig({})).toEqual({
      hostname: "127.0.0.1",
      port: 4310,
      dataDirectory: join(homedir(), ".movo"),
      databasePath: join(homedir(), ".movo", "app.sqlite"),
      ffprobePath: undefined,
      ffmpegPath: undefined,
      ytdlpPath: undefined,
    });
  });

  it.each(["", "abc", "80", "65536", "4310.5"])("rejects invalid port %s", (port) => {
    expect(() => readPort(port)).toThrow(/Expected/u);
    expect(() => readServerConfig({ PORT: port })).toThrow(/Expected/u);
  });

  it("rejects a relative data directory", () => {
    expect(() => readServerConfig({ MOVO_DATA_DIR: "./data" })).toThrow("must be an absolute path");
  });

  it.each(["0.0.0.0", "example.com"])("keeps desktop on loopback despite %s", (address) => {
    const config = readServerConfig({ MOVO_BIND_ADDRESS: address }, { desktop: true });
    expect(config.hostname).toBe("127.0.0.1");
  });

  it("rejects an unsupported bind address", () => {
    expect(() => readServerConfig({ MOVO_BIND_ADDRESS: "example.com" })).toThrow(/Expected/u);
  });

  it("honors data directory, bind address and port overrides", () => {
    const dataDirectory = join(homedir(), "custom-movo-data");
    expect(
      readServerConfig({
        MOVO_DATA_DIR: dataDirectory,
        MOVO_BIND_ADDRESS: "0.0.0.0",
        PORT: "4500",
      }),
    ).toEqual({
      hostname: "0.0.0.0",
      port: 4500,
      dataDirectory,
      databasePath: join(dataDirectory, "app.sqlite"),
      ffprobePath: undefined,
      ffmpegPath: undefined,
      ytdlpPath: undefined,
    });
  });

  it("preserves explicit executable overrides and rejects empty ones", () => {
    const config = readServerConfig({
      FFPROBE_PATH: "custom-ffprobe",
      FFMPEG_PATH: "custom-ffmpeg",
      YTDLP_PATH: "custom-ytdlp",
    });
    expect(config.ffprobePath).toBe("custom-ffprobe");
    expect(config.ffmpegPath).toBe("custom-ffmpeg");
    expect(config.ytdlpPath).toBe("custom-ytdlp");
    expect(() => readServerConfig({ FFPROBE_PATH: "" })).toThrow(/Expected/u);
    expect(() => readServerConfig({ FFMPEG_PATH: "" })).toThrow(/Expected/u);
    expect(() => readServerConfig({ YTDLP_PATH: "" })).toThrow(/Expected/u);
  });
});
