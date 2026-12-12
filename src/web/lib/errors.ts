import type { ErrorParameters } from "../../shared/contracts/media.ts";
import type { FailureKind } from "../../shared/contracts/ask.ts";
import { minSimilarLetters, type DictionaryProblem } from "../../shared/transcript-dictionary.ts";
import i18n, { resources } from "../i18n.ts";

type ErrorCode = keyof typeof resources.en.errors;
const messages = resources.en.errors;
const savedErrors = new Map(
  Object.keys(messages)
    .filter((key): key is ErrorCode => Object.hasOwn(messages, key))
    .filter((code) => !messages[code].includes("{{"))
    .map((code) => [messages[code], code]),
);

export function jobError(detail: string, kind?: FailureKind | null) {
  const code = savedErrors.get(detail) ?? (kind && kind !== "other" ? kind : "job");
  return i18n.t(code, { ns: "errors", detail });
}

export function dictionaryProblemText({ code, phrase, target }: DictionaryProblem) {
  return i18n.t(code, { ns: "errors", phrase, target, minimum: minSimilarLetters });
}

export function requestError(detail: string, code?: ErrorCode, parameters?: ErrorParameters) {
  const known = code ?? savedErrors.get(detail);
  return known
    ? i18n.t(known, { ns: "errors", ...parameters })
    : i18n.t("errors:request", { detail });
}
