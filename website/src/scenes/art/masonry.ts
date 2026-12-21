import { abs, fix, max, min, mix, round, type Point } from "../geometry";
import {
  CUT,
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
  shape,
  span,
  stipple,
  tube,
  mirror,
} from "./pen";

function wall(
  d: number,
  y0: number,
  y1: number,
  outer: (y: number) => number,
  thick: (y: number) => number,
) {
  const edge = (f: (y: number) => number) =>
      span(24, (t): Point => {
        const y = mix(y0, y1, t);
        return [f(y), y];
      }),
    inside = (y: number) => outer(y) - d * thick(y);
  let out = ink(line([...edge(outer), ...edge(inside).toReversed()]) + "Z", 0, SHADE),
    fine = "",
    joint = "";
  for (let y = y0, i = 0; y < y1; i++) {
    const h = min(y1 - y, 17 + rnd() * 15 + (y - y0) / 260),
      t = thick(y),
      long = (i % 2 ? 0.66 : 0.4) + rnd() * 0.06,
      o = outer(y),
      m = o - d * t * long,
      q: Point[] = [
        [o, y],
        [m, y],
        [m, y + h],
        [outer(y + h), y + h],
      ],
      luck = rnd();
    joint += line([
      [o, y],
      [m, y],
      [m, y + h],
    ]);
    if (luck < 0.5) fine += hatch(q, -45, d > 0 ? 3 : 3.9, 0.12);
    else if (luck < 0.7) fine += stipple(min(o, m) + 2, y + 2, t * long - 4, h - 4, 7);
    const n = inside(y) + d * t * 0.1;
    if (rnd() < 0.62)
      joint += line(
        bend(
          [
            [m, y + h * 0.5],
            [mix(m, n, 0.4), y + h * (0.2 + rnd() * 0.4)],
            [n, y + h * rnd()],
          ],
          3,
        ),
      );
    fine += stipple(min(m, n), y, abs(m - n), h, 3) + `M${fix(n)} ${fix(y)}v${fix(h * 0.8)}`;
    y += h;
  }
  return out + ink(fine, HAIR) + ink(joint, 0.9) + ink(line(edge(outer)) + line(edge(inside)), CUT);
}

function timbers(y: number, a: number, b: number) {
  let o = "",
    d = "";
  for (let x = a + 26; x < b - 16; x += 58 + rnd() * 22) {
    const q = quad(x, y + 9, 15, 23);
    o +=
      shape(q, MID, WASH) +
      ink(
        line(oval(x + 4, y + 22, 4, 5, -80, 80, 6)) +
          line(oval(x + 3, y + 22, 8, 9, -62, 62, 6)) +
          hatch(quad(x + 15, y + 10, 5, 18), 45, 3) +
          `M${fix(x + 8)} ${y + 20}l5 -6`,
        HAIR,
      );
    d += `M${fix(x + 34 + rnd() * 9)} ${y}v9`;
  }
  return (
    o +
    box(a, y, b - a, 9, MID, PAPER) +
    ink(d + hatch(quad(a, y + 1, b - a, 7), 62, 13, 0.4), HAIR) +
    ink(`M${a} ${y}H${b}`, CUT)
  );
}

function slab(x0: number, y: number, half: number, over: number) {
  const left: Point[] = [
    [-half, 0],
    [-half - 5, 4],
    [-half - 5, 10],
    [-half, 14],
    [-half, 22],
    [-over - 8, 22],
    [-over - 2, 38],
    [-over + 8, 52],
  ];
  const q = place(
      [...left, ...mirror(left).toReversed()].filter((_, i) => i < 6 || i > 9),
      x0,
      y,
    ),
    corbel = (d: number) =>
      place(
        [
          [half - 4, 22],
          [over - 12, 22],
          [over - 12, 58],
          [over + 2, 56],
          [half - 8, 30],
        ],
        x0,
        y,
        1,
        d,
      );
  return (
    [-1, 1]
      .map((d) => shape(corbel(d), CUT, SHADE) + ink(hatch(corbel(d), -45, 3.4, 0.1), HAIR))
      .join("") +
    shape(q, CUT, SHADE) +
    ink(hatch(q, -45, 4.2, 0.15), HAIR) +
    ink(
      span(max(1, round(half / 46)), (t) => `M${fix(x0 - half + t * half * 2)} ${y + 2}v19`).join(
        "",
      ),
      0.9,
    )
  );
}

function rail(y: number, a: number, b: number) {
  let d = "";
  for (let x = a; x <= b; x += 11.5) d += `M${fix(x)} ${y}v-42`;
  return (
    ink(d + `M${a} ${y - 21}H${b}`, HAIR) +
    ink(`M${a} ${y}v-46M${b} ${y}v-46M${(a + b) / 2} ${y}v-45`, 2) +
    tube(`M${a} ${y - 44}H${b}`, 2)
  );
}

export { wall, timbers, slab, rail };
