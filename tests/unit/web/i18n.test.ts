import { PartialDownloadError } from "../../../src/web/lib/download-links.ts";
import { ApiError } from "../../../src/web/lib/api.ts";
import { describeBulkDeletion } from "../../../src/web/lib/library-selection.ts";
import { afterEach, expect, test } from "vitest";
import i18n, { resources } from "../../../src/web/i18n.ts";
import { jobError, requestError } from "../../../src/web/lib/errors.ts";
import enDesktop from "../../../src/web/locales/en/desktop.json" with { type: "json" };
import plDesktop from "../../../src/web/locales/pl/desktop.json" with { type: "json" };

type Catalog = { readonly [name: string]: string | Catalog };

function entries(catalog: Catalog, prefix = ""): [string, string][] {
  return Object.entries(catalog).flatMap(([key, value]): [string, string][] => {
    const path = prefix + key;
    return typeof value === "string" ? [[path, value]] : entries(value, path + ".");
  });
}

const parameters = (message: string) => new Set(message.match(/\{\{[^}]+\}\}/gu));

const filled = (message: string) =>
  message.replace(/\{\{(\w+)\}\}/gu, (_, name: string) => `<${name}>`);

afterEach(async () => {
  await i18n.changeLanguage("en");
});

test("provides complete localized messages including all plural forms and interpolation variables", () => {
  const catalogs = {
    en: { ...resources.en, desktop: enDesktop },
    pl: { ...resources.pl, desktop: plDesktop },
  };
  const source = new Map(entries(catalogs.en));
  for (const [locale, catalog] of Object.entries(catalogs)) {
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

test("recognizes every saved diagnostic by its English text and restores its parameters", async () => {
  const { request: _request, job: _job, ...known } = resources.en.errors;
  await i18n.changeLanguage("pl");
  const translated = Object.entries(known).map(([code, message]) => [
    code,
    jobError(filled(message)),
  ]);
  const { request: _plRequest, job: _plJob, ...expected } = resources.pl.errors;
  expect(Object.fromEntries(translated)).toEqual(
    Object.fromEntries(Object.entries(expected).map(([code, message]) => [code, filled(message)])),
  );
});

test("translates a saved diagnostic nested in another one and keeps technical details", async () => {
  await i18n.changeLanguage("pl");
  expect(
    jobError(
      "Local transcription failed. Check free memory and the native runtime prerequisites, then retry. The media operation timed out. Try again.",
    ),
  ).toBe(
    `Lokalna transkrypcja nie powiodła się. Sprawdź wolną pamięć i wymagane składniki systemu, a następnie spróbuj ponownie. ${resources.pl.errors.timeout}`,
  );
  expect(requestError("untranslated", "providerTimeout", { source: "The server" })).toContain(
    "(Serwer)",
  );
  expect(jobError("Anthropic didn't answer: overloaded")).toBe(
    "Usługa nie odpowiedziała (Anthropic): overloaded",
  );
});

test("leaves names chosen by the user alone even when they match a diagnostic", async () => {
  await i18n.changeLanguage("pl");
  expect(requestError("untranslated", "duplicateTag", { name: "media tools" })).toContain(
    "media tools",
  );
});

test("formats retained API failures and rejected bulk items in the active language", async () => {
  const cause = new Error("offline");
  const network = new ApiError(0, "network", cause);
  const http = new ApiError(502, "http");
  const rejected = [
    {
      title: "Demo",
      error: new ApiError(404, {
        error: "This recording no longer exists.",
        code: "recordingMissing",
      }),
    },
  ];
  expect(network.cause).toBe(cause);
  expect(http.message).toBe("The local app returned HTTP 502.");
  expect(describeBulkDeletion(1, rejected)).toContain("This recording no longer exists.");
  await i18n.changeLanguage("pl");
  expect(network.message).toContain("Nie można połączyć");
  expect(http.message).toBe("Aplikacja lokalna zwróciła błąd HTTP 502.");
  expect(describeBulkDeletion(1, rejected)).toContain("To nagranie już nie istnieje.");
});

test("retranslates the queued count and underlying error after a partially successful download", async () => {
  const failure = new PartialDownloadError(2, new ApiError(502, "http"));
  expect(failure.message).toBe("2 downloads added. The local app returned HTTP 502.");
  await i18n.changeLanguage("pl");
  expect(failure.message).toBe("Dodano 2 pobrania. Aplikacja lokalna zwróciła błąd HTTP 502.");
});
