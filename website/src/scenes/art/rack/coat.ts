import type { Point } from "../../geometry";
import {
  CUT,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  hatch,
  ink,
  line,
  place,
  shape,
  mirror,
} from "../pen";

function coat(x: number, y: number) {
  const at = (q: readonly Point[], d = 1) => place(q, x, y, 1, d);
  const sleeve = bend(
    [
      [16, 34],
      [32, 40],
      [43, 66],
      [52, 112],
      [57, 152],
      [37, 158],
      [30, 122],
      [24, 84],
    ],
    5,
  );
  const right: Point[] = [
      [9, 12],
      [24, 24],
      [33, 40],
      [35, 70],
      [38, 112],
      [44, 160],
      [51, 207],
    ],
    hem: Point[] = [
      [51, 207],
      [38, 213],
      [26, 208],
      [12, 214],
      [0, 209],
      [-13, 214],
      [-27, 208],
      [-39, 213],
      [-51, 207],
    ];
  const body = [...bend(right, 5), ...bend(hem, 5), ...bend(mirror(right).toReversed(), 5)];
  let o = "";
  for (const d of [-1, 1]) {
    const cuff: Point[] = [
      [56, 140],
      [58, 154],
      [37, 160],
      [35, 146],
    ];
    o +=
      shape(at(sleeve, d), MID, WASH) +
      shape(at(cuff, d), MID, SHADE) +
      ink(
        line(
          bend(
            at(
              [
                [26, 52],
                [37, 84],
                [42, 120],
                [44, 138],
              ],
              d,
            ),
            5,
          ),
        ) +
          line(
            bend(
              at(
                [
                  [34, 60],
                  [43, 92],
                  [48, 128],
                ],
                d,
              ),
              5,
            ),
          ) +
          line(
            at(
              [
                [39, 148],
                [57, 143],
              ],
              d,
            ),
          ),
        HAIR,
      );
    o += ink(
      hatch(
        at(
          d > 0
            ? [
                [38, 60],
                [50, 112],
                [55, 140],
                [46, 142],
                [40, 104],
              ]
            : [
                [20, 60],
                [30, 120],
                [35, 144],
                [42, 142],
                [34, 100],
              ],
          d,
        ),
        78,
        2.3,
        0.4,
      ),
      HAIR,
    );
  }
  o += shape(at(body), CUT * 0.8, PAPER);
  const folds: Point[][] = [
    [
      [6, 30],
      [16, 70],
      [20, 130],
      [26, 206],
    ],
    [
      [14, 34],
      [26, 80],
      [31, 140],
      [38, 210],
    ],
    [
      [-8, 30],
      [-18, 76],
      [-23, 138],
      [-27, 206],
    ],
    [
      [-15, 36],
      [-28, 90],
      [-34, 150],
      [-40, 210],
    ],
    [
      [20, 150],
      [23, 180],
      [22, 208],
    ],
    [
      [-12, 160],
      [-13, 186],
      [-12, 212],
    ],
  ];
  o +=
    ink(folds.map((f) => line(at(bend(f, 6)))).join(""), HAIR) +
    ink(
      hatch(
        at([
          [16, 60],
          [34, 66],
          [38, 112],
          [49, 204],
          [36, 210],
          [30, 150],
          [24, 100],
        ]),
        80,
        2.3,
        0.4,
      ) +
        hatch(
          at([
            [-4, 40],
            [0, 40],
            [2, 206],
            [-8, 210],
            [-4, 120],
          ]),
          84,
          2.2,
          0.5,
        ) +
        hatch(
          at([
            [-24, 120],
            [-18, 120],
            [-16, 206],
            [-26, 206],
          ]),
          84,
          2.8,
          0.6,
        ),
      HAIR,
    );
  o +=
    shape(
      at(
        bend(
          [
            [-3, 34],
            [-4, 90],
            [-5, 150],
            [-6, 211],
            [7, 211],
            [8, 150],
            [8, 90],
            [8, 34],
          ],
          4,
        ),
      ),
      MID,
      WASH,
    ) +
    ink(
      line(
        at(
          bend(
            [
              [5.4, 38],
              [5.4, 100],
              [4.6, 206],
            ],
            5,
          ),
        ),
      ),
      HAIR,
      "none",
      'stroke-dasharray="3 2.4"',
    );
  for (const v of [58, 90, 122, 154])
    o +=
      ink(
        line(
          at([
            [8, v],
            [15, v + 1],
          ]),
        ),
        1.2,
      ) +
      shape(
        at([
          [-1, v - 2.4],
          [8, v - 1.6],
          [8, v + 2.4],
          [-1, v + 1.8],
        ]),
        1,
        "var(--line)",
      );
  for (const d of [-1, 1]) {
    const q: Point[] = [
      [15, 130],
      [36, 134],
      [38, 146],
      [16, 143],
    ];
    o +=
      shape(at(q, d), MID, WASH) +
      ink(
        line(
          at(
            [
              [17, 140],
              [36, 143],
            ],
            d,
          ),
        ),
        HAIR,
        "none",
        'stroke-dasharray="3 2.4"',
      ) +
      ink(
        line(
          at(
            [
              [17, 143],
              [19, 170],
              [39, 172],
              [38, 146],
            ],
            d,
          ),
        ),
        HAIR,
      );
  }
  o +=
    shape(
      at(
        bend(
          [
            [-13, 20],
            [-12, 8],
            [0, 4],
            [12, 8],
            [13, 20],
            [0, 30],
            [-13, 20],
          ],
          5,
        ),
      ),
      MID,
      "var(--line)",
    ) +
    ink(
      line(
        at(
          bend(
            [
              [-4, 8],
              [-3, -1],
              [3, -1],
              [4, 8],
            ],
            5,
          ),
        ),
      ),
      2,
    );
  for (const d of [-1, 1]) {
    const q = bend(
      [
        [12, 7],
        [18, 18],
        [17, 32],
        [4, 40],
        [1, 33],
        [8, 23],
        [12, 7],
      ],
      4,
    );
    o += shape(at(q, d), MID, d > 0 ? SHADE : WASH) + ink(hatch(at(q, d), 60, 2.4, 0.2), HAIR);
  }
  return o;
}

export { coat };
