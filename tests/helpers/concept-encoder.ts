import { queryPrompt } from "../../src/server/semantic/semantic-search.ts";
import { vectorDimensions } from "../../src/server/semantic/vectors.ts";

const concepts = [
  ["money", "budget", "budżet", "budżetu", "pieniądze", "geld"],
  ["cooking", "recipes", "gotowanie", "kochen"],
];

export function conceptVector(text: string) {
  const vector = new Float32Array(vectorDimensions);
  const words =
    (text.startsWith(queryPrompt)
      ? text.slice(queryPrompt.length)
      : text.replace(/^title: .*? \| text: /u, "")
    )
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  for (const word of words) {
    const concept = concepts.findIndex((group) => group.includes(word));
    const dimension =
      concept >= 0
        ? concept
        : concepts.length + ((word.length * 31 + (word.codePointAt(0) ?? 0)) % 300);
    vector[dimension] = (vector[dimension] ?? 0) + (concept >= 0 ? 1 : 0.05);
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
}
