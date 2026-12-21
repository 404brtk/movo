import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";
import { executableName } from "../../src/server/process/platform.ts";

const target = `${process.platform}-${process.arch}`;
const engines = new Map([
  ["win32-x64", "cpu-vulkan"],
  ["linux-x64", "cpu-vulkan"],
  ["darwin-arm64", "metal"],
]);
const engine = engines.get(target);
if (!engine) throw new Error(`Unsupported desktop target: ${target}`);

const pinned = (await readFile(".node-version", "utf8")).trim();
if (process.versions.node !== pinned) throw new Error(`Build movo with Node ${pinned}.`);

const output = resolve("dist/desktop");
await rm(output, { recursive: true, force: true, maxRetries: 3 });
await mkdir(output, { recursive: true });
const copy = (source: string, destination = source) =>
  cp(source, join(output, destination), { recursive: true, dereference: true });

if (!process.argv.includes("--without-node")) {
  const bin = dirname(process.execPath);
  await copy(process.execPath, executableName("node"));
  await copy(join(bin, process.platform === "win32" ? "." : "..", "LICENSE"), "LICENSE-node.txt");
}
await copy("dist/web");
await copy("migrations");
await writeFile(join(output, "package.json"), JSON.stringify({ type: "module", private: true }));

const nativePackages = ["better-sqlite3", "transcribe-cpp", "sherpa-onnx-node", "onnxruntime-node"];
const result = await build({
  entryPoints: [
    "dist/server/server/main.js",
    "dist/server/server/models/validation-worker.js",
    "dist/server/server/semantic/encoder-worker.js",
    "dist/server/server/transcriptions/worker.js",
  ],
  outdir: join(output, "dist/server/server"),
  entryNames: "[name]",
  bundle: true,
  platform: "node",
  target: `node${pinned}`,
  format: "esm",
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  external: nativePackages,
  metafile: true,
  legalComments: "eof",
});

const runtimePackages = [
  ...nativePackages,
  "onnxruntime-common",
  "koffi",
  `@koromix/koffi-${target}`,
  `@transcribe-cpp/${target}-${engine}`,
  `sherpa-onnx-${target.replace("win32", "win")}`,
];
for (const name of runtimePackages) {
  const path = join("node_modules", name);
  await cp(path, join(output, path), {
    recursive: true,
    dereference: true,
    filter: (file) =>
      ![
        join(path, "node_modules"),
        join("node_modules/better-sqlite3/deps"),
        join("node_modules/better-sqlite3/src"),
        join("node_modules/better-sqlite3/binding.gyp"),
        join("node_modules/better-sqlite3/prebuilds"),
        join("node_modules/onnxruntime-node/bin"),
        join("node_modules/@koromix/koffi-linux-x64/musl_x64"),
      ].includes(file),
  });
}
await copy(`node_modules/better-sqlite3/prebuilds/${target}.node`);
await copy(`node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/${process.arch}`);

const inputs = Object.keys(result.metafile.inputs);
const bundled = new Set(
  inputs.flatMap(
    (file) =>
      file.match(/^node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?(?:@[^/]+\/)?[^/]+/)?.[0] ?? [],
  ),
);
for (const path of bundled) {
  await cp(path, join(output, "licenses", path.slice("node_modules/".length)), {
    recursive: true,
    filter: (file) =>
      file === path || /^(license|copying|notice|package\.json)/i.test(file.slice(path.length + 1)),
  });
}
