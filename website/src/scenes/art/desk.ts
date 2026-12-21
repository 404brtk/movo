import { mix, type Point } from "../geometry";
import {
  CUT,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  box,
  hatch,
  ink,
  line,
  oval,
  quad,
  rod,
  shape,
} from "./pen";

function laptop(x: number, y: number, half: number, flare: number) {
  const at = (u: number, t: number): Point => [x + u * mix(half - 8, half + flare, t), y + t * 38],
    patch = (a: number, b: number, t: number, v: number, w = HAIR, f = PAPER) =>
      shape([at(a, t), at(b, t), at(b, v), at(a, v)], w, f);
  let o =
    box(x - half * 0.72, y - 5, half * 1.44, 7, MID, SHADE) +
    patch(-1, 1, 0, 1, MID, WASH) +
    patch(-0.86, 0.86, 0.07, 0.58, HAIR, SHADE);
  for (let r = 0; r < 5; r++) {
    const n = r === 4 ? 9 : 15 - (r % 2);
    for (let i = 0; i < n; i++) {
      const wide = r === 4 && i === 4,
        w = 1.68 / (r === 4 ? 14 : n),
        a = -0.84 + (r === 4 ? (i > 4 ? i + 5 : i) : i) * w;
      o += patch(a + 0.006, a + w * (wide ? 6 : 1) - 0.006, 0.09 + r * 0.097, 0.165 + r * 0.097);
    }
  }
  o += patch(-0.25, 0.25, 0.64, 0.95);
  const lip: Point[] = [
    at(-1, 1),
    at(1, 1),
    [x + half + flare - 4, y + 46],
    [x + half + flare - 22, y + 49],
    [x - half - flare + 22, y + 49],
    [x - half - flare + 4, y + 46],
  ];
  return (
    o +
    shape(lip, MID) +
    ink(line(oval(x, y + 38, 38, 5, 180, 0, 10)) + hatch(lip, 0, 1.8, 0.6), HAIR) +
    ink(
      hatch(
        [
          [x - half - 10, y + 50],
          [x + half + flare + 26, y + 50],
          [x + half + flare + 6, y + 56],
          [x - half + 10, y + 56],
        ],
        0,
        1.8,
        0.4,
      ),
      HAIR,
    )
  );
}

function desk(x: number, y: number, w: number, h: number) {
  const leg = [13, 13, 13, 8, 12, 9, 10, 7, 5],
    far = [9, 9, 9, 6, 8, 6, 5];
  let o =
    rod(x + 70, y + 40, x + 66, y + h - 5, 8, far) +
    rod(x + w - 70, y + 40, x + w - 66, y + h - 5, 8, far) +
    shape([
      [x + 16, y - 14],
      [x + w - 16, y - 14],
      [x + w + 6, y + 18],
      [x - 6, y + 18],
    ]) +
    ink(
      hatch(
        [
          [x + 14, y - 10],
          [x + w - 14, y - 10],
          [x + w, y + 16],
          [x, y + 16],
        ],
        0,
        3.4,
        0.75,
      ),
      HAIR,
    );
  o +=
    box(x - 8, y + 18, w + 16, 10, CUT) +
    box(x + 12, y + 28, w - 24, 38, MID, PAPER) +
    ink(
      hatch(quad(x + 12, y + 28, w - 24, 8), 62, 3.2, 0.2) +
        hatch(quad(x + 12, y + 30, w - 24, 35), 0, 5.4, 0.7),
      HAIR,
    );
  for (const t of [0.3, 0.7]) {
    const c = x + w * t;
    o +=
      box(c - 74, y + 36, 148, 24, MID) +
      shape(oval(c, y + 48, 4.5, 4.5), MID, WASH) +
      ink(
        hatch(quad(c - 72, y + 37, 144, 22), 0, 3.6, 0.7) +
          hatch(quad(c + 2, y + 53, 10, 5), 45, 2),
        HAIR,
      );
  }
  return (
    o +
    rod(x + 20, y + 28, x + 20, y + h, 14, leg) +
    rod(x + w - 20, y + 28, x + w - 20, y + h, 14, leg) +
    ink(hatch(oval(x + w / 2 + 20, y + h + 2, w * 0.52, 4), 0, 2, 0.7), HAIR)
  );
}

const socket = (x: number, y: number) =>
  box(x - 20, y - 21, 20, 42, MID, WASH) +
  box(x - 26, y - 14, 7, 28, MID) +
  ink(
    hatch(quad(x - 9, y - 20, 9, 40), 90, 1.9, 0.2) + `M${x - 26} ${y - 6}h6M${x - 26} ${y + 6}h6`,
    HAIR,
  ) +
  ink(line(oval(x - 10, y - 15, 1.5, 1.5)) + line(oval(x - 10, y + 15, 1.5, 1.5)), HAIR);

const plugArt =
  box(-34, -11, 26, 22, MID, "var(--primary)") +
  box(-8, -8, 5, 16, MID) +
  ink("M-3 -5h13M-3 5h13", 2.4) +
  ink("M-28 -6v12M-23 -6v12M-18 -6v12", HAIR, "none", 'stroke="#fff"');

export { laptop, desk, socket, plugArt };
