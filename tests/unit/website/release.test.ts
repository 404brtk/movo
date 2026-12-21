import { expect, it } from "vitest";
import { parseRelease } from "../../../website/src/release.ts";

const assets = ["x64-setup.exe", "amd64.AppImage", "aarch64.dmg", "aarch64.app.tar.gz"].map(
  (suffix) => {
    const name = `movo_1.12.3_${suffix}`;
    return {
      name,
      browser_download_url: `https://github.com/404brtk/movo/releases/download/v1.12.3/${name}`,
    };
  },
);
const release = { tag_name: "v1.12.3", assets };

it("selects the desktop installers from a release with updater artifacts", () => {
  const { version, downloads } = parseRelease(release);
  expect(version).toBe("1.12.3");
  expect(downloads.windows).toMatch(/x64-setup\.exe$/);
  expect(downloads.mac).toMatch(/aarch64\.dmg$/);
  expect(downloads.linux).toMatch(/amd64\.AppImage$/);
});

it("rejects incomplete or redirected releases", () => {
  expect(() => parseRelease({ ...release, assets: assets.slice(1) })).toThrow("x64-setup.exe");
  expect(() =>
    parseRelease({
      ...release,
      assets: assets.map((asset) => ({ ...asset, browser_download_url: "https://example.org" })),
    }),
  ).toThrow("invalid installer");
  expect(() => parseRelease({ ...release, tag_name: "latest" })).toThrow("tag");
  expect(() => parseRelease({ message: "Not Found" })).toThrow(/tag_name/);
});
