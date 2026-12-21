import type { Point } from "../geometry";
import { ink, line, place, shape } from "./pen";

function buoy(x: number, y: number, s: number) {
  const p = (q: readonly Point[]) => place(q, x, y, s);
  return (
    shape(
      p([
        [-17, 0],
        [-13, -12],
        [13, -12],
        [17, 0],
        [12, 7],
        [-12, 7],
      ]),
      1.2,
      "var(--primary)",
    ) +
    ink(
      line(
        p([
          [-8, -12],
          [-3, -46],
        ]),
      ) +
        line(
          p([
            [8, -12],
            [3, -46],
          ]),
        ) +
        line(
          p([
            [-6, -24],
            [6, -24],
          ]),
        ) +
        line(
          p([
            [-5, -35],
            [5, -35],
          ]),
        ) +
        line(
          p([
            [-6, -24],
            [5, -35],
          ]),
        ),
      1.2,
    ) +
    shape(
      p([
        [-5, -56],
        [5, -56],
        [5, -46],
        [-5, -46],
      ]),
      1,
      "#fff",
    ) +
    ink(
      line(
        p([
          [-26, 8],
          [-10, 6],
          [0, 9],
          [12, 6],
          [28, 8],
        ]),
      ),
      1,
    )
  );
}

export { buoy };
