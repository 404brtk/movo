import { mix } from "../geometry";
import {
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  hatch,
  ink,
  line,
  oval,
  place,
  round3d,
  shape,
  span,
  tube,
  type Profile,
} from "./pen";

function stove(x: number, y: number) {
  const { at, arc, turned } = round3d(x, y - 170, 0.3),
    up = (l: Profile) => l.map(([r, v, ring]): Profile[number] => [r, y - v, ring]);
  const leg = (d: number) =>
    shape(
      place(
        bend([
          [34, -44],
          [52, -34],
          [56, -16],
          [66, -2],
          [66, 0],
          [52, 0],
          [44, -20],
          [30, -30],
        ]),
        x,
        y,
        1,
        d,
      ),
      MID,
      SHADE,
    );
  let o = "";
  o +=
    leg(-1) +
    leg(1) +
    turned(
      up([
        [40, 32, MID],
        [48, 36],
        [48, 44, MID],
        [42, 50, MID],
        [40, 62],
        [52, 84],
        [58, 108],
        [55, 134],
        [45, 156],
        [43, 166, MID],
        [56, 170],
        [56, 177, MID],
        [50, 181, MID],
        [26, 190],
        [16, 212],
      ]),
      MID,
      WASH,
      15,
      true,
    );
  o += ink(line(arc(58, y - 110)) + line(arc(50, y - 80)) + line(arc(50, y - 146)), HAIR);
  const door = [at(57, -30, y - 88), at(57, 22, y - 88), at(55, 22, y - 134), at(55, -30, y - 134)],
    grate = span(5, (t) =>
      line([at(57, mix(-24, 16, t), y - 96), at(56, mix(-24, 16, t), y - 124)]),
    ).join("");
  return (
    o +
    shape(door, MID) +
    ink(hatch(door, 45, 3, 0.1), HAIR) +
    shape(
      [at(57, -26, y - 94), at(57, 18, y - 94), at(56, 18, y - 127), at(56, -26, y - 127)],
      MID,
      "var(--glow)",
    ) +
    ink(grate, 1.6) +
    ink(line([at(58, 24, y - 112), at(62, 34, y - 112)]), 2.4) +
    ink(hatch(oval(x + 30, y + 2, 92, 4), 0, 2, 0.6), HAIR) +
    kettle(x - 22, y - 181)
  );
}

function kettle(x: number, y: number) {
  const { turned } = round3d(x, y - 60, 0.3);
  return (
    tube(
      line(
        place(
          bend([
            [-17, -32],
            [-22, -56],
            [0, -68],
            [22, -56],
            [17, -32],
          ]),
          x,
          y,
        ),
      ),
      3,
    ) +
    shape(
      place(
        bend(
          [
            [-18, -18],
            [-30, -26],
            [-34, -40],
            [-39, -41],
            [-36, -44],
            [-30, -42],
            [-25, -32],
            [-15, -28],
          ],
          4,
        ),
        x,
        y,
      ),
    ) +
    turned(
      [
        [21, y, MID],
        [23, y - 5],
        [25, y - 14],
        [20, y - 26],
        [11, y - 33, MID],
        [10, y - 36],
      ],
      MID,
      PAPER,
      10,
    ) +
    shape(oval(x, y - 39, 3.4, 3.4))
  );
}

export { stove };
