import { type RecordingId, recordings } from "../../demo/data";
import {
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  place,
  quad,
  rnd,
  seed,
  shape,
} from "../art/pen";
import { type Point, $, context2d, find, floor, item, locale, min, round, svg } from "../geometry";

const SPINES: (number | RecordingId)[] = [2, "edda", 6, "harbour", 4, "fog", 7, "pier", 2],
  pen = context2d(document.createElement("canvas"));

const titleOf = (id: RecordingId) => recordings[id].title[locale];

function spine(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  book?: { id: RecordingId; title: string },
) {
  const title = book?.title;
  const bands = title ? [0.035, 0.06, 0.94, 0.965] : [0.14, 0.3, 0.72, 0.86],
    dark = !title && rnd() < 0.3,
    q: Point[] = [
      [x, y],
      [x, y - h + 2],
      ...oval(x + w / 2, y - h + 2, w / 2, 1.8, 180, 360, 6),
      [x + w, y],
    ];
  const body =
    shape(q, MID, fill) +
    ink(
      bands
        .map(
          (t) =>
            line(oval(x + w / 2, y - h * t, w / 2, 1.1, 180, 0, 5)) +
            line(oval(x + w / 2, y - h * t - 3, w / 2, 1.1, 180, 0, 5)),
        )
        .join("") +
        hatch(quad(x + w * 0.76, y - h + 5, w * 0.24, h - 7), 90, 1.8, 0.5) +
        (dark ? hatch(quad(x, y - h * 0.69, w, h * 0.36), 0, 2.2, 0.12) : ""),
      HAIR,
    );
  if (!title) return body;
  return `<g class="book" id="b-${book.id}">${body}${box(x + 5, y - h * 0.915, w - 10, h * 0.83, HAIR, PAPER)}
<text transform="translate(${x + w / 2 + 4.6} ${y - h / 2}) rotate(-90)" text-anchor="middle" font-size="13" font-weight="550" letter-spacing="-.15" stroke="none" fill="var(--foreground)">${title}</text></g>`;
}

function drawShelf() {
  const shelf = $("shelf"),
    w = round(shelf.clientWidth),
    slim = w < 460,
    y = 252;
  if (!w) return;
  seed(8);
  pen.font = '550 13px "Inter Variable",sans-serif';
  const tall = (id: RecordingId) => (pen.measureText(titleOf(id)).width + 22) / 0.83;
  let o = "",
    at = 14,
    full = false;
  for (const bx of [0.07, 0.93])
    o += shape(
      place(
        bend(
          [
            [-5, 10],
            [-5, 36],
            [-2, 40],
            [2, 36],
            [6, 24],
            [26, 18],
            [30, 10],
          ],
          4,
        ),
        w * bx,
        y,
        1,
        bx < 0.5 ? 1 : -1,
      ),
      MID,
      WASH,
    );
  const small = (n: number) => {
    while (n-- && !full) {
      const b = 12 + rnd() * 12,
        h = 118 + rnd() * 62;
      if (at + b > w - 16) {
        full = true;
        break;
      }
      o += spine(at, y, b, h, item([PAPER, WASH, SHADE], floor(rnd() * 3)));
      at += b + 1;
    }
  };
  for (const s of SPINES) {
    if (typeof s === "string") {
      if (at + 37 > w - 16) break;
      o += spine(at, y, 36, tall(s), PAPER, { id: s, title: titleOf(s) });
      at += 37.5;
    } else small(slim ? min(1, s) : s);
  }
  for (let i = 0; i < w / 12; i++) {
    if (full || at >= w - 92) break;
    small(1);
  }
  if (at < w - 60) {
    const lean: Point[] = [
      [at + 33, y],
      [at, y - 108],
      [at + 15, y - 113],
      [at + 49, y - 4],
    ];
    o +=
      shape(lean, MID, WASH) +
      ink(
        line([
          [at + 28, y - 17],
          [at + 44, y - 21],
        ]) +
          line([
            [at + 5, y - 93],
            [at + 20, y - 98],
          ]) +
          hatch(
            [
              [at + 43, y - 2],
              [at + 10, y - 111],
              [at + 15, y - 112],
              [at + 48, y - 4],
            ],
            73,
            1.8,
            0.4,
          ),
        HAIR,
      );
  }
  o +=
    box(0.5, y, w - 1, 10) +
    ink(
      hatch(quad(4, y + 1, w - 8, 8), 1, 2.8, 0.7) +
        hatch(quad(8, y + 11, w - 16, 5), 60, 3.4, 0.4),
      HAIR,
    ) +
    ink(`M1 ${y}h${w - 2}`, 1.6);
  shelf.innerHTML = svg(w, 294, o, `height="294"`);
  const selected = shelf.dataset.pulled;
  if (selected) find(`#b-${selected}`, document, SVGGElement)?.classList.add("out");
}

export { drawShelf };
