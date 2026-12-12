import { expect, it } from "vitest";
import i18n from "../../../../src/web/i18n.ts";
import { speakerNames } from "../../../../src/web/lib/speaker-filter.ts";
import { transcriptSpeakers } from "../../../../src/web/lib/speaker-labels.ts";

it("localizes unnamed speakers and conjunctions without changing assigned names", async () => {
  const speakers = transcriptSpeakers({
    words: [{ speaker: 1 }, { speaker: 2 }],
    speakers: [{ id: 1, name: "Speaker 7" }],
  });
  const labels = () => speakerNames(speakers.ids.map(speakers.label));
  const previous = i18n.language;
  try {
    await i18n.changeLanguage("pl");
    expect(labels()).toBe("Speaker 7 i Mówca 2");
    await i18n.changeLanguage("en");
    expect(labels()).toBe("Speaker 7 and Speaker 2");
  } finally {
    await i18n.changeLanguage(previous);
  }
});
