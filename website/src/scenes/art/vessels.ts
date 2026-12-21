import { fix, type Point } from "../geometry";
import { HAIR, bend, hatch, ink, line, place, shape, span } from "./pen";

const flock = (list: readonly [x: number, y: number, s: number][]) =>
  ink(
    list
      .map(([x, y, s]) => {
        const n = (v: number) => fix(v * s);
        return `M${fix(x - 13 * s)} ${fix(y - 2 * s)}q${n(7)} ${n(-7)} ${n(13)} ${n(2)}q${n(6)} ${n(-10)} ${n(14)} ${n(-4)}`;
      })
      .join(""),
    1.2,
  );

const sloop = (x: number, y: number, s: number) => {
  const p = (q: readonly Point[]) => place(q, x, y, s),
    main = p([
      [-2, -44],
      [-2, -8],
      [-26, -8],
    ]),
    jib = p([
      [1, -40],
      [1, -9],
      [21, -8],
    ]);
  return (
    shape(
      p([
        [-27, -5],
        [26, -7],
        [18, 0],
        [-20, 0],
      ]),
      HAIR,
      "var(--line)",
    ) +
    ink(
      line(
        p([
          [0, -6],
          [0, -48],
        ]),
      ),
      0.8,
    ) +
    shape(main, 0.8) +
    shape(jib, 0.8) +
    ink(hatch(main, 88, 2.6, 0.5) + hatch(jib, 88, 2.6, 0.5), 0.4)
  );
};

const steamer = (x: number, y: number, s: number) => {
  const p = (q: readonly Point[]) => place(q, x, y, s);
  return (
    shape(
      p([
        [-44, -8],
        [42, -10],
        [35, 0],
        [-38, 0],
      ]),
      HAIR,
      "var(--line)",
    ) +
    shape(
      p([
        [-20, -9],
        [-20, -18],
        [18, -18],
        [18, -9],
      ]),
      0.8,
    ) +
    shape(
      p([
        [-8, -18],
        [-8, -25],
        [12, -25],
        [12, -18],
      ]),
      0.8,
    ) +
    shape(
      p([
        [-3, -25],
        [-2, -38],
        [5, -38],
        [6, -25],
      ]),
      0.8,
      "var(--primary)",
    ) +
    ink(
      line(
        p([
          [-30, -9],
          [-30, -30],
        ]),
      ) +
        line(
          p([
            [30, -10],
            [30, -28],
          ]),
        ),
      0.8,
    ) +
    ink(
      span(5, (t) =>
        line(
          p([
            [-16 + t * 30, -14],
            [-13 + t * 30, -14],
          ]),
        ),
      ).join(""),
      0.8,
    ) +
    ink(
      line(
        bend(
          p([
            [1, -40],
            [-8, -48],
            [-22, -47],
            [-34, -54],
            [-52, -52],
          ]),
        ),
      ) +
        line(
          bend(
            p([
              [1, -40],
              [-4, -45],
              [-18, -43],
              [-30, -48],
            ]),
          ),
        ),
      0.6,
      "none",
      'opacity=".7"',
    )
  );
};

export { flock, sloop, steamer };
