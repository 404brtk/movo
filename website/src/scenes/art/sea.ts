import { type Point, fix, max, min, round } from "../geometry";
import { HAIR, hatch, ink, line, place, rnd, shape } from "./pen";

function sea(
  y0: number,
  y1: number,
  a: number,
  b: number,
  color: string,
  alpha: (t: number) => number,
  skip: (x: number, y: number, w: number) => boolean = () => false,
  first = 3,
) {
  let o = "";
  for (let y = y0 + 4, gap = first; y < y1; y += gap, gap *= 1.045) {
    const t = (y - y0) / (y1 - y0);
    let d = "";
    for (let x = a - rnd() * 80; x < b;) {
      const w = 24 + rnd() * (60 + t * 200);
      if (x + w > a && !skip(max(a, x), y, w))
        d += `M${fix(max(a, x))} ${fix(y)}q${fix(w / 4)} ${fix(-1 - t * 2)} ${fix(w / 2)} 0t${fix(min(w / 2, b - x - w / 2))} 0`;
      x += w + 14 + rnd() * (50 + t * 90);
    }
    o += ink(
      d,
      round((0.6 + t * 0.9) * 10) / 10,
      "none",
      `stroke="${color}" opacity="${alpha(t).toFixed(2)}"`,
    );
  }
  return o;
}

function ship(x: number, y: number, s: number) {
  const p = (q: readonly Point[]) => place(q, x, y, s);
  return (
    shape(
      p([
        [-30, -6],
        [0, -5],
        [34, -9],
        [25, 0],
        [-24, 0],
      ]),
      HAIR,
      "var(--line)",
    ) +
    ink(
      line(
        p([
          [-10, -6],
          [-10, -46],
        ]),
      ) +
        line(
          p([
            [10, -7],
            [10, -40],
          ]),
        ) +
        line(
          p([
            [30, -8],
            [42, -14],
          ]),
        ),
      HAIR,
    ) +
    (
      [
        [
          [-11, -42],
          [-11, -9],
          [-28, -9],
        ],
        [
          [9, -36],
          [9, -9],
          [-7, -9],
        ],
        [
          [12, -36],
          [12, -10],
          [38, -13],
        ],
      ] satisfies Point[][]
    )
      .map((q) => shape(p(q), HAIR) + ink(hatch(p(q), 88, 2.4, 0.5), 0.4))
      .join("")
  );
}

export { sea, ship };
