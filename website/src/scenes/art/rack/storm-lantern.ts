import type { Point } from "../../geometry";
import {
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  ink,
  line,
  oval,
  place,
  round3d,
  shape,
  tube,
  type Profile,
  mirror,
} from "../pen";

function stormLantern(x: number, y: number) {
  const { turned } = round3d(x, y + 40, 0.34),
    up = (l: Profile) => l.map(([r, v, ring]): Profile[number] => [r, y + v, ring]),
    at = (q: readonly Point[], d = 1) => place(q, x, y, 1, d),
    globe: Point[] = [
      [11, 106],
      [19, 98],
      [22.5, 86],
      [20, 72],
      [12, 61],
    ];
  const bulb = [...bend(globe, 5), ...bend(mirror(globe).toReversed(), 5)],
    pipe = (d: number) =>
      tube(
        line(
          at(
            bend(
              [
                [9, 47],
                [22, 44],
                [32, 51],
                [34, 70],
                [34, 100],
                [31, 116],
                [22, 121],
              ],
              6,
            ),
            d,
          ),
        ),
        4.4,
      ) +
      ink(
        line(
          at(
            bend(
              [
                [33, 56],
                [35.5, 72],
                [35.5, 100],
                [32, 115],
              ],
              6,
            ),
            d,
          ),
        ),
        HAIR,
      );
  let o = `<circle class="halo" cx="${x}" cy="${y + 84}" r="118" fill="url(#halo)" stroke="none"/>`;
  o += tube(
    line(
      at(
        bend(
          [
            [-33, 72],
            [-32, 46],
            [-17, 12],
            [-3, 1],
            [3, 1],
            [17, 12],
            [32, 46],
            [33, 72],
          ],
          7,
        ),
      ),
    ),
    1.6,
  );
  o += turned(
    up([
      [7, 24],
      [12, 27, MID],
      [12, 31],
      [7, 32],
      [7, 37],
      [15, 41, MID],
      [15, 46],
      [11, 49],
      [11, 60, MID],
    ]),
    MID,
    WASH,
    7,
  );
  o +=
    shape(at(bulb), MID, PAPER) +
    `<path class="burn" d="${line(at(bulb))}Z" fill="url(#burn)" stroke="none"/>`;
  o +=
    turned(
      up([
        [8, 101],
        [8, 106],
        [13, 108, MID],
        [13, 112],
      ]),
      MID,
      SHADE,
      5,
    ) +
    ink(
      at([[0, 0]])
        .map(() => `M${x - 2.5} ${y + 101}v-5h5v5`)
        .join(""),
      1.4,
      PAPER,
    );
  o += `<g class="flame">${
    shape(
      at(
        bend(
          [
            [0, 70],
            [5, 82],
            [6, 91],
            [0, 98],
            [-6, 91],
            [-4, 82],
            [0, 70],
          ],
          6,
        ),
      ),
      1.2,
      "var(--flame)",
    ) +
    shape(
      at(
        bend(
          [
            [0, 82],
            [2.6, 89],
            [0, 95],
            [-2.6, 89],
            [0, 82],
          ],
          5,
        ),
      ),
      0,
      "#fff",
    )
  }</g>`;
  o +=
    ink(
      line(
        at(
          bend(
            [
              [-15, 70],
              [-18, 84],
              [-15, 98],
            ],
            5,
          ),
        ),
      ) +
        line(
          at(
            bend(
              [
                [-11, 68],
                [-13, 78],
              ],
              4,
            ),
          ),
        ),
      1.3,
      "none",
      'opacity=".55"',
    ) +
    tube(line(oval(x, y + 78, 24, 5, 0, 180)) + line(oval(x, y + 94, 24, 5, 0, 180)), 1.2) +
    pipe(-1) +
    pipe(1);
  o +=
    turned(
      up([
        [17, 112],
        [27, 117, MID],
        [28, 121, MID],
        [28, 138, MID],
        [25, 143, MID],
      ]),
      1.6,
      "var(--highlight)",
      12,
    ) +
    shape(oval(x - 17, y + 117, 5, 2.4), MID, SHADE) +
    ink(`M${x + 15} ${y + 108}h12`, 1.8) +
    shape(oval(x + 29, y + 108, 3.4, 3.4), MID, "var(--primary)");
  return o;
}

export { stormLantern };
