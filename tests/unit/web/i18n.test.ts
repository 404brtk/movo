import { afterEach, expect, test } from "vitest";
import i18n, { resources } from "../../../src/web/i18n.ts";
import { jobError, requestError } from "../../../src/web/lib/errors.ts";

type Catalog = { readonly [name: string]: string | Catalog };

function entries(catalog: Catalog, prefix = ""): [string, string][] {
  return Object.entries(catalog).flatMap(([key, value]): [string, string][] => {
    const path = prefix + key;
    return typeof value === "string" ? [[path, value]] : entries(value, path + ".");
  });
}

const parameters = (message: string) => new Set(message.match(/\{\{[^}]+\}\}/gu));

afterEach(async () => {
  await i18n.changeLanguage("en");
});

test("provides complete localized messages including all plural forms and interpolation variables", () => {
  const source = new Map(entries(resources.en));
  for (const [locale, catalog] of Object.entries(resources)) {
    const actual = new Map(entries(catalog));
    const forms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    const expected = new Map<string, string>();
    for (const [key, message] of source) {
      if (key.endsWith("_other") && source.has(key.replace(/_other$/u, "_one"))) {
        for (const form of forms) {
          const variant = key.replace(/_other$/u, "_" + form);
          expected.set(variant, source.get(variant) ?? message);
        }
      } else expected.set(key, message);
    }
    expect(new Set(actual.keys())).toEqual(new Set(expected.keys()));
    for (const [key, original] of expected) {
      const text = actual.get(key) ?? "";
      expect(text.trim()).not.toBe("");
      expect(parameters(text)).toEqual(parameters(original));
    }
  }
});

test("translates error codes and saved diagnostics without losing unknown details", async () => {
  await i18n.changeLanguage("pl");
  expect(requestError("untranslated", "recordingMissing")).toBe("To nagranie już nie istnieje.");
  expect(jobError("The translation was stopped.")).toBe("Tłumaczenie zatrzymano.");
  expect(requestError("untranslated", "duplicateTag", { name: "R&D <1>" })).toBe(
    "Tag „R&D <1>” już istnieje. Wybierz inną nazwę.",
  );
  expect(jobError("FFmpeg EIO")).toContain("FFmpeg EIO");
  await i18n.changeLanguage("en");
  expect(jobError("The translation was stopped.")).toBe("The translation was stopped.");
});
