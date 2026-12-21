import { HAIR, MID, WASH, bend, hatch, ink, line, oval, quad, seed, shape, tube } from "./pen";
import { cap } from "./rack/cap";
import { coat } from "./rack/coat";
import { glasses } from "./rack/glasses";
import { stormLantern } from "./rack/storm-lantern";

const HANGINGS = {
  coat: { draw: coat, reach: 60 },
  cap: { draw: cap, reach: 48 },
  glasses: { draw: glasses, reach: 38 },
  lantern: { draw: stormLantern, reach: 46 },
};

type Hanging = keyof typeof HANGINGS;

const HALO = `<defs><radialGradient id="halo"><stop offset="0" stop-color="var(--flame)" stop-opacity=".5"/><stop offset=".45" stop-color="var(--flame)" stop-opacity=".2"/><stop offset="1" stop-color="var(--flame)" stop-opacity="0"/></radialGradient><radialGradient id="burn"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="var(--flame)" stop-opacity=".75"/></radialGradient></defs>`;

const hook = (x: number, y: number) =>
  shape(oval(x, y + 2, 7, 10), MID, WASH) +
  ink(`M${x} ${y - 4}h.1M${x} ${y + 8}h.1`, 1.6) +
  tube(
    line(
      bend(
        [
          [x, y + 4],
          [x + 1, y + 16],
          [x + 9, y + 18],
          [x + 11, y + 9],
        ],
        6,
      ),
    ),
    3,
  ) +
  shape(oval(x + 11, y + 7, 3.2, 3.2), MID);

const peg = (x: number) =>
  tube(
    line(
      bend(
        [
          [x + 4, 31],
          [x + 9, 32],
          [x + 11, 24],
        ],
        4,
      ),
    ),
    3,
  ) + shape(oval(x + 11, 21, 3.2, 3.2), MID);

function hooks(things: readonly Hanging[]) {
  seed(19);
  const w = things.reduce((n, t) => n + HANGINGS[t].reach * 2 + 16, 0),
    tall = things.includes("coat") ? 246 : 184,
    board = quad(2, 8, w - 4, 24);
  let o =
    HALO +
    shape(board, 1.6, WASH) +
    ink(
      hatch(board, 0.6, 3.2, 0.6) +
        hatch(quad(6, 33, w - 10, 6), 62, 3.2, 0.3) +
        [0.17, 0.58, 0.86]
          .map((t) => line(oval(w * t, 21, 7, 3)) + line(oval(w * t, 21, 12, 5.4, 20, 200)))
          .join(""),
      HAIR,
    ) +
    [10, w - 10]
      .map((u) => shape(oval(u, 20, 2.6, 2.6), 1) + ink(`M${u - 1.4} 21.200l2.800 -2.400`, 0.8))
      .join("");
  let at = 0,
    front = "",
    pegs = "";
  for (const t of things) {
    const { draw, reach } = HANGINGS[t],
      x = at + reach + 8;
    o += hook(x, 14);
    front += draw(x + 8, 32);
    if (t !== "cap") pegs += peg(x);
    at += reach * 2 + 16;
  }
  return { w, tall, art: o + front + pegs };
}

export type { Hanging };
export { hooks };
