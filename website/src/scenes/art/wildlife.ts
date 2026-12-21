import type { Point } from "../geometry";
import { FOAM, bend, ink, line, oval, place, shape, spin } from "./pen";

const gull = (x: number, y: number, s: number, tilt = 0) => {
  const p = (q: readonly Point[]) =>
      spin(
        q.map(([a, b]): Point => [a * s, b * s]),
        tilt,
        x,
        y,
      ),
    wing = (d: number) =>
      shape(
        p([
          ...bend(
            [
              [d * 2, -1],
              [d * 11, -9],
              [d * 22, -8],
              [d * 33, 1],
            ],
            5,
          ),
          ...bend(
            [
              [d * 33, 1],
              [d * 21, -4],
              [d * 10, -3],
              [d * 2, 3],
            ],
            5,
          ),
        ]),
        0.9,
        "#fff",
      ) +
      shape(
        p([
          [d * 26, -5],
          [d * 33, 1],
          [d * 24, -2.5],
        ]),
        0,
        "var(--line)",
      );
  return (
    wing(-1) +
    wing(1) +
    shape(p(oval(0, 1.5, 3.2, 5)), 0.9, "#fff") +
    shape(
      p([
        [-1.4, 6],
        [1.4, 6],
        [0, 9],
      ]),
      0,
      "var(--primary)",
    )
  );
};

const fish = (x: number, y: number, s: number, d: number) =>
  ink(
    line(
      bend(
        place(
          [
            [-12, -5],
            [-6, 0],
            [4, -5],
            [14, 0],
            [4, 5],
            [-6, 0],
            [-12, 5],
          ],
          x,
          y,
          s,
          d,
        ),
        4,
      ),
    ),
    1.1,
    "none",
    FOAM,
  ) +
  ink(
    line(
      place(
        [
          [9, -1],
          [9.2, -1],
        ],
        x,
        y,
        s,
        d,
      ),
    ),
    1.6,
    "none",
    FOAM,
  );

export { fish, gull };
