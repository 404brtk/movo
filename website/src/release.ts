import { Schema } from "effect";

const repository = "404brtk/movo";
export const github = `https://github.com/${repository}`;

const decodeRelease = Schema.decodeUnknownSync(
  Schema.Struct({
    tag_name: Schema.String,
    assets: Schema.Array(
      Schema.Struct({ name: Schema.String, browser_download_url: Schema.String }),
    ),
  }),
);

export function parseRelease(data: unknown) {
  const { tag_name: tag, assets } = decodeRelease(data);
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Unexpected release tag: ${tag}`);
  const version = tag.slice(1);
  function installer(suffix: string) {
    const name = `movo_${version}_${suffix}`;
    const url = `${github}/releases/download/${tag}/${name}`;
    if (!assets.some((asset) => asset.name === name && asset.browser_download_url === url)) {
      throw new Error(`Missing or invalid installer: ${name}`);
    }
    return url;
  }
  return {
    version,
    downloads: {
      windows: installer("x64-setup.exe"),
      mac: installer("aarch64.dmg"),
      linux: installer("amd64.AppImage"),
    },
  };
}

export type Release = ReturnType<typeof parseRelease>;

export async function latestRelease() {
  const token = process.env.GITHUB_TOKEN;
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "movo-website",
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub release request failed: HTTP ${response.status}`);
  return parseRelease(await response.json());
}
