import type { Point } from "../../geometry";
import {
  HAIR,
  MID,
  SHADE,
  WASH,
  bend,
  box,
  ink,
  line,
  oval,
  place,
  round3d,
  shape,
  stipple,
  tube,
  type Profile,
} from "../pen";

function glasses(x: number, y: number) {
  const at = (q: readonly Point[]) => place(q, x, y),
    strap = (d: number) =>
      tube(
        line(
          at(
            bend(
              [
                [0, 0],
                [d * 6, 14],
                [d * 17, 48],
                [d * 24, 76],
                [d * 23, 84],
              ],
              6,
            ),
          ),
        ),
        2.6,
      );
  let o = strap(-1) + strap(1);
  o +=
    shape(
      at([
        [-9, 88],
        [9, 88],
        [9, 96],
        [-9, 96],
      ]),
      MID,
      WASH,
    ) +
    shape(
      at([
        [-8, 112],
        [8, 112],
        [8, 119],
        [-8, 119],
      ]),
      MID,
      WASH,
    );
  for (const d of [-1, 1]) {
    const c = d * 17,
      { turned } = round3d(x + c, y + 60, 0.34),
      up = (l: Profile) => l.map(([r, v, ring]): Profile[number] => [r, y + v, ring]);
    o +=
      turned(
        up([
          [8, 70],
          [8.5, 76, MID],
          [6.5, 79],
          [6.5, 84],
        ]),
        MID,
        SHADE,
        5,
      ) +
      turned(
        up([
          [9, 84],
          [12.5, 90],
          [12.5, 108, MID],
          [11, 113],
          [14.5, 138, MID],
          [15.5, 139],
          [15.5, 147],
        ]),
        1.5,
        "var(--highlight)",
        8,
      ) +
      ink(stipple(x + c - 10, y + 92, 14, 15, 22) + stipple(x + c - 10, y + 115, 14, 20, 22), 0.8);
    o +=
      shape(oval(x + c, y + 147, 15.5, 4.6), MID, WASH) +
      shape(oval(x + c, y + 147, 11, 3), 1, "var(--line)") +
      ink(line(oval(x + c, y + 147, 8, 2, 190, 260, 6)), 1, "none", 'stroke="#fff"') +
      shape(oval(x + d * 24, y + 85, 2.6, 2.6), 1);
  }
  return (
    o +
    box(x - 4, y + 78, 8, 46, MID) +
    box(x - 5.5, y + 98, 11, 11, MID, "var(--primary)") +
    ink(
      [0, 1, 2, 3].map((i) => `M${x - 3.6 + i * 2.4} ${y + 99}v9`).join(""),
      0.8,
      "none",
      'stroke="#fff"',
    ) +
    ink(`M${x + 2} ${y + 80}v16M${x + 2} ${y + 111}v11`, HAIR)
  );
}

export { glasses };
