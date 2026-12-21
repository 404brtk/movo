import { max, type Point } from "../../geometry";
import { HAIR, MID, PAPER, SHADE, bend, hatch, ink, line, oval, shape, spin, tube } from "../pen";

function cap(x: number, y: number) {
  const p = (q: readonly Point[]) => spin(q, -0.13, x, y),
    crown = bend(
      [
        [-31, 33],
        [-40, 24],
        [-39, 11],
        [-24, 1],
        [0, -3],
        [24, 1],
        [39, 11],
        [40, 24],
        [31, 33],
      ],
      5,
    ),
    band = [...oval(0, 30, 31, 7, 180, 0, 16), ...oval(0, 43, 30, 7, 0, 180, 16)],
    peak = [
      ...oval(0, 43, 30, 7, 180, 0, 16),
      ...bend(
        [
          [30, 43],
          [26, 55],
          [0, 64],
          [-26, 55],
          [-30, 43],
        ],
        6,
      ),
    ];
  return (
    shape(p(crown), 1.7, PAPER) +
    ink(
      hatch(p(crown.map(([a, b]) => [max(a, 12), b])), 62, 2.5, 0.35) +
        line(
          p(
            bend(
              [
                [-38, 18],
                [-18, 8],
                [8, 7],
                [38, 17],
              ],
              6,
            ),
          ),
        ) +
        line(
          p(
            bend(
              [
                [-28, 12],
                [-22, 22],
                [-24, 30],
              ],
              4,
            ),
          ),
        ) +
        line(
          p(
            bend(
              [
                [20, 10],
                [17, 20],
                [20, 29],
              ],
              4,
            ),
          ),
        ),
      HAIR,
    ) +
    shape(p(band), MID, SHADE) +
    ink(hatch(p(band), 82, 2.2, 0.1), HAIR) +
    shape(p(peak), MID, "var(--line)") +
    ink(
      line(
        p(
          bend(
            [
              [-21, 53],
              [0, 59],
              [16, 56],
            ],
            6,
          ),
        ),
      ),
      1.2,
      "none",
      'stroke="#fff" opacity=".8"',
    ) +
    tube(line(p(oval(0, 42, 30, 7, 176, 4, 16))), 2) +
    [-1, 1].map((d) => shape(p(oval(d * 29, 42, 2.8, 2.8)), 1)).join("") +
    shape(
      p([
        [-7, 18],
        [7, 18],
        [8, 30],
        [0, 36],
        [-8, 30],
      ]),
      MID,
      "var(--primary)",
    ) +
    ink(
      line(
        p([
          [-2, 31],
          [-1.2, 23],
          [1.2, 23],
          [2, 31],
        ]),
      ) +
        line(
          p([
            [-3.4, 31.5],
            [3.4, 31.5],
          ]),
        ) +
        line(
          p([
            [-4, 24],
            [-6, 23],
          ]),
        ) +
        line(
          p([
            [4, 24],
            [6, 23],
          ]),
        ),
      1,
      "none",
      'stroke="#fff"',
    )
  );
}

export { cap };
