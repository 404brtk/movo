import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import config from "../../../../.oxlintrc.json" with { type: "json" };

test("rejects literal JSX and accessible labels and hard-coded key names while allowing translated text", () => {
  const cwd = mkdtempSync(join(tmpdir(), "movo-translations-"));
  try {
    const web = join(cwd, "src", "web");
    mkdirSync(web, { recursive: true });
    writeFileSync(
      join(cwd, ".oxlintrc.json"),
      JSON.stringify({
        ...config,
        options: { ...config.options, typeAware: false },
        jsPlugins: config.jsPlugins.map((plugin) => ({
          ...plugin,
          specifier: resolve(plugin.specifier),
        })),
      }),
    );
    writeFileSync(
      join(web, "raw.tsx"),
      'export const raw = <button aria-label="Delete">Delete</button>;',
    );
    writeFileSync(join(web, "key.tsx"), "export const key = <kbd>Enter</kbd>;");
    writeFileSync(
      join(web, "translated.tsx"),
      "export const translated = (label:string) => <button aria-label={label}>{label}</button>;",
    );
    const result = spawnSync(
      process.execPath,
      [
        resolve("tooling/lint/run.ts"),
        "--format=unix",
        "src/web/raw.tsx",
        "src/web/key.tsx",
        "src/web/translated.tsx",
      ],
      { cwd, encoding: "utf8", timeout: 20000 },
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output.match(/raw.tsx.+jsx-no-literals/gu)).toHaveLength(2);
    expect(output.match(/key.tsx.+jsx-no-literals/gu)).toHaveLength(1);
    expect(output).not.toContain("translated.tsx:");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
