import { sceneText } from "../i18n/scenes";
import { $, floor, locale } from "./geometry";

const HEARD = sceneText[locale].nightWatch.split(" "),
  liveEl = $("live"),
  pctEl = $("pct"),
  barEl = $("bar");

let pct = 41,
  lastWords = -1,
  lastPercent = -1;

function work(dt: number) {
  pct = pct >= 99 ? 41 : pct + dt * 0.9;
  const wordCount = 42 + floor(((pct - 41) / 58) * (HEARD.length - 42)),
    whole = floor(pct);
  if (wordCount !== lastWords) {
    lastWords = wordCount;
    liveEl.textContent = HEARD.slice(0, wordCount).join(" ");
  }
  if (whole !== lastPercent) {
    lastPercent = whole;
    pctEl.textContent = `${whole}%`;
  }
  barEl.style.transform = `scaleX(${pct / 100})`;
}

export { work };
