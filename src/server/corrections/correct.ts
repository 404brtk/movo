import { Schema } from "effect";
import { wordText } from "../../shared/contracts/transcriptions.ts";
import { changedRuns } from "../../shared/sequence-diff.ts";
import { wordTokens } from "../../shared/transcript-edits.ts";
import { jsonText, type PlannedPassage, type SavedPassage } from "../ai/passage-batches.ts";
import { MediaError } from "../media/error.ts";

const Response = Schema.fromJsonString(
  Schema.Array(Schema.Tuple([Schema.Number.check(Schema.isInt()), wordText(12000)])),
);

export const correctionOutputGrowth = 1.1;

export const correctionRetryInstructions =
  "The previous response had invalid JSON, passage IDs that were not requested, repeated IDs or empty text.";

const quotedList = (words: readonly string[]) =>
  words.map((word) => JSON.stringify(word)).join(", ");

const maxTermLength = 100;
const maxTerms = 200;
const Terms = Schema.fromJsonString(Schema.Array(wordText(maxTermLength)));

export const termOutputGrowth = 0.1;

export const termRetryInstructions = "The previous response was not a JSON array of strings.";

const userNotes = (notes: string | null) =>
  notes
    ? [
        `Notes from the user about this recording, to guide you only on what it is about and how its names and terms are spelled: ${JSON.stringify(notes)}.`,
      ]
    : [];

export const termInstructions = (title: string, notes: string | null) =>
  [
    `Read passages of the transcript of a recording titled ${JSON.stringify(title)}, made by speech recognition.`,
    ...userNotes(notes),
    "List the proper names, brands, products, places and technical terms they mention, each once, spelled and capitalized as the recording uses them where the recognizer got them right.",
    "When the recognizer wrote the same name in different ways, list only its correct form.",
    "The optional before and after passages are context only. Each requested passage is [id, text].",
    "Return only a JSON array of strings. Return [] when the passages mention none.",
  ].join(" ");

export function readTerms(text: string, batch: readonly PlannedPassage[]): SavedPassage[] {
  let terms: readonly string[];
  try {
    terms = Schema.decodeUnknownSync(Terms)(jsonText(text));
  } catch (cause) {
    throw new MediaError(
      "unsupported",
      "The model listed the recording's names in a form Movo can't read. Try again or choose another model.",
      cause,
    );
  }
  const found = JSON.stringify([...new Set(terms.map((term) => term.trim()).filter(Boolean))]);
  return batch.map(({ key }, index) => ({ key, text: index === 0 ? found : "[]" }));
}

export const collectTerms = (saved: readonly string[]) =>
  [...new Set(saved.flatMap((text) => Schema.decodeUnknownSync(Terms)(text)))].slice(0, maxTerms);

export function correctionInstructions({
  title,
  notes,
  terms,
  spellings,
  neverChange,
}: {
  title: string;
  notes: string | null;
  terms: readonly string[];
  spellings: readonly string[];
  neverChange: readonly string[];
}) {
  return [
    `Correct speech recognition errors in passages of the transcript of a recording titled ${JSON.stringify(title)}.`,
    "Fix only words the recognizer misheard, such as misspelled names, brands, places and technical terms, and words that are clearly wrong for the context.",
    ...userNotes(notes),
    ...(terms.length > 0
      ? [
          `Names and terms this recording uses, as it spells them: ${quotedList(terms)}. Spell and capitalize a misheard form of one of them the same way, keeping its grammatical form.`,
        ]
      : []),
    "Keep everything else exactly as it is: wording, word order, grammar, punctuation, filler words and the language. Never rephrase, translate, summarize or complete a sentence.",
    "Keep each corrected word in the grammatical form of the word it replaces, with the same case, number and ending.",
    ...(spellings.length > 0 ? [`Known correct spellings: ${quotedList(spellings)}.`] : []),
    ...(neverChange.length > 0 ? [`Never change these words: ${quotedList(neverChange)}.`] : []),
    "The optional before and after passages are context only. Each requested passage is [id, text].",
    "Return only a JSON array of [id, corrected text] pairs for the passages you changed, each with its whole corrected text. Return [] when no passage needs a fix.",
  ].join(" ");
}

const changedWords = (before: readonly string[], after: readonly string[]) =>
  changedRuns(before, after).reduce(
    (total, run) =>
      total + Math.max(run.beforeEnd - run.beforeStart, run.afterEnd - run.afterStart),
    0,
  );

export function isCorrection(original: string, corrected: string) {
  const before = wordTokens(original);
  const after = wordTokens(corrected);
  return after.length > 0 && changedWords(before, after) <= Math.max(2, before.length / 2);
}

export function readCorrections(
  text: string,
  batch: readonly PlannedPassage[],
  onRejected: () => void,
): SavedPassage[] {
  let corrections: Map<number, string>;
  try {
    const output = Schema.decodeUnknownSync(Response)(jsonText(text));
    corrections = new Map(output.map(([id, value]) => [id, value.replace(/\s+/gu, " ").trim()]));
    if (corrections.size !== output.length) throw new Error("Repeated passage IDs");
    if ([...corrections.keys()].some((id) => !batch.some((entry) => entry.id === id)))
      throw new Error("Passage IDs that were not requested");
  } catch (cause) {
    throw new MediaError(
      "unsupported",
      "The model returned corrections in a form Movo can't read. Try again or choose another model.",
      cause,
    );
  }
  return batch.map(({ id, key, passage }) => {
    const corrected = corrections.get(id);
    if (corrected === undefined || corrected === passage.text) return { key, text: passage.text };
    if (isCorrection(passage.text, corrected)) return { key, text: corrected };
    onRejected();
    return { key, text: passage.text };
  });
}
