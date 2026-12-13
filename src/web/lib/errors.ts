import type { ErrorParameters } from "../../shared/contracts/media.ts";
import { minSimilarLetters, type DictionaryProblem } from "../../shared/transcript-dictionary.ts";
import i18n, { resources } from "../i18n.ts";

type ErrorCode = keyof typeof resources.en.errors;
const messages = resources.en.errors;
const unknownErrorCodes: readonly ErrorCode[] = ["request", "job"];
const messageParameters = new Set(["detail", "source", "tools"]);

function messagePattern(message: string) {
  const seen = new Set<string>();
  const source = message
    .split(/\{\{(\w+)\}\}/u)
    .map((part, index) => {
      if (index % 2 === 0) return part.replace(/[\\^$.*+?()[\]{}|]/gu, "\\$&");
      if (seen.has(part)) return `\\k<${part}>`;
      seen.add(part);
      return `(?<${part}>.+?)`;
    })
    .join("");
  return new RegExp(`^${source}$`, "su");
}

const savedErrors = Object.keys(messages)
  .filter((key): key is ErrorCode => Object.hasOwn(messages, key))
  .filter((code) => !unknownErrorCodes.includes(code))
  .map((code) => ({ code, pattern: messagePattern(messages[code]) }));

const translateParameters = (parameters: ErrorParameters): ErrorParameters =>
  Object.fromEntries(
    Object.entries(parameters).map(([name, value]) => [
      name,
      typeof value === "string" && messageParameters.has(name)
        ? (translateSaved(value) ?? value)
        : value,
    ]),
  );

const translateCode = (code: ErrorCode, parameters: ErrorParameters = {}): string =>
  i18n.t(code, { ns: "errors", ...translateParameters(parameters) });

function translateSaved(message: string) {
  for (const { code, pattern } of savedErrors) {
    const match = pattern.exec(message);
    if (match) return translateCode(code, match.groups);
  }
  return undefined;
}

export const jobError = (detail: string) =>
  translateSaved(detail) ?? i18n.t("errors:job", { detail });

export function dictionaryProblemText({ code, phrase, target }: DictionaryProblem) {
  return i18n.t(code, { ns: "errors", phrase, target, minimum: minSimilarLetters });
}

export const requestError = (detail: string, code?: ErrorCode, parameters?: ErrorParameters) =>
  code
    ? translateCode(code, parameters)
    : (translateSaved(detail) ?? i18n.t("errors:request", { detail }));
