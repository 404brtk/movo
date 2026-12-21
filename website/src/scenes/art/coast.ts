import { type Point, fix, item, max, min, mix, sin } from "../geometry";
import {
  HAIR,
  PAPER,
  SHADE,
  WASH,
  bend,
  hatch,
  ink,
  line,
  oval,
  place,
  rnd,
  shape,
  span,
} from "./pen";

function hills(x: number, y: number, w: number, high: number, side: number) {
  let o = "";
  for (let i = 0; i < 3; i++) {
    const ridge: Point[] = [
      [0, 0],
      ...span(84, (t): Point => [
        t * w * (1 - 0.2 * i),
        -(1 - t) *
          high *
          (1 - 0.23 * i) *
          (1 + 0.18 * sin(14 * t + i * 7) + 0.09 * sin(32 * t) + rnd() * 0.085),
      ]),
    ];
    o +=
      shape(ridge, 0.8, item([WASH, SHADE, "var(--highlight-strong)"], i)) +
      ink(hatch(ridge, side * 61, 3, 0.9), HAIR);
  }
  return `<g opacity=".54" transform="translate(${fix(x)} ${fix(y)}) scale(${side} 1)">${o}</g>`;
}

function village(x: number, y: number, s: number, side: number, whole = true) {
  const p = (q: readonly Point[]) => place(q, x, y, s, side),
    at = (u: number, v: number): Point => [x + u * s * side, y + v * s],
    THIN = 0.7,
    ROOFS = ["var(--line)", "oklch(.7 .09 257)", "oklch(.56 .12 258)"] as const;
  let o = "",
    fine = "";
  const house = (
    u: number,
    v: number,
    w: number,
    h: number,
    deep: number,
    roof: number,
    tone: 0 | 1 | 2,
    chimney = false,
  ) => {
    const top = v - h,
      peak = top - roof;
    o +=
      shape(
        p([
          [u + w, v],
          [u + w + deep, v],
          [u + w + deep, top],
          [u + w, top],
        ]),
        THIN,
        SHADE,
      ) +
      shape(
        p([
          [u, v],
          [u, top],
          [u + w / 2, peak],
          [u + w, top],
          [u + w, v],
        ]),
        THIN,
        PAPER,
      ) +
      shape(
        p([
          [u + w / 2, peak],
          [u + w / 2 + deep, peak],
          [u + w + deep + 1.2, top + 0.8],
          [u + w + 1, top + 0.8],
        ]),
        THIN,
        ROOFS[tone],
      ) +
      ink(
        line(
          p([
            [u - 1.2, top + 1],
            [u + w / 2, peak],
            [u + w + 1, top + 0.8],
          ]),
        ),
        1.1,
      );
    for (let k = u + w + 2.4; k < u + w + deep - 1.6; k += 3.6)
      fine += line(
        p([
          [k, v - h * 0.62],
          [k, v - h * 0.38],
        ]),
      );
    fine += line(
      p([
        [u + w / 2, v - 0.6],
        [u + w / 2, v - h * 0.42],
      ]),
    );
    if (chimney)
      o += shape(
        p([
          [u + w / 2 + deep * 0.6, peak + 1],
          [u + w / 2 + deep * 0.6, peak - 3.6],
          [u + w / 2 + deep * 0.6 + 2.4, peak - 3.6],
          [u + w / 2 + deep * 0.6 + 2.4, peak + 1],
        ]),
        0.6,
        PAPER,
      );
  };
  const poplar = (u: number, v: number, h: number) => {
    const q = p(
      bend(
        (
          [
            [0, 0],
            [-h * 0.17, -h * 0.3],
            [-h * 0.12, -h * 0.72],
            [0, -h],
            [h * 0.13, -h * 0.7],
            [h * 0.17, -h * 0.28],
            [0, 0],
          ] satisfies Point[]
        ).map(([a, b]): Point => [u + a, v + b]),
        4,
      ),
    );
    o += shape(q, THIN, "oklch(.83 .07 256)") + ink(hatch(q, 74, 2, 0.5), 0.45);
  };
  const bush = (u: number, v: number, r: number) => {
    o += shape(p(oval(u, v, r, r * 0.9, 180, 360, 10)), THIN, "oklch(.83 .07 256)");
  };
  o += shape(
    p(
      bend(
        [
          [-4, 0],
          [4, -3],
          [26, -4.5],
          [58, -7],
          [92, -6],
          [118, -3],
          [130, 0],
        ],
        5,
      ),
    ),
    THIN,
    PAPER,
  );
  if (whole) {
    poplar(48, -7, 15);
    poplar(87, -7, 19);
    poplar(92, -6, 14);
    o +=
      shape(
        p([
          [60, -6],
          [82, -6],
          [82, -15],
          [60, -15],
        ]),
        THIN,
        SHADE,
      ) +
      shape(
        p([
          [60, -15],
          [63, -22],
          [80, -22],
          [83.5, -15],
        ]),
        THIN,
        ROOFS[2],
      );
    o +=
      shape(
        p([
          [52, -6],
          [60.5, -6],
          [60.5, -26],
          [52, -26],
        ]),
        THIN,
        PAPER,
      ) +
      shape(
        p([
          [51, -26],
          [56.2, -43],
          [61.5, -26],
        ]),
        THIN,
        ROOFS[0],
      ) +
      ink(
        line(
          p([
            [56.2, -43],
            [56.2, -48],
          ]),
        ) +
          line(
            p([
              [54.5, -46],
              [57.9, -46],
            ]),
          ),
        0.8,
      );
    fine +=
      line(
        p([
          [56.2, -19],
          [56.2, -22.5],
        ]),
      ) +
      line(
        p([
          [66, -8.5],
          [66, -12],
        ]),
      ) +
      line(
        p([
          [71, -8.5],
          [71, -12],
        ]),
      ) +
      line(
        p([
          [76, -8.5],
          [76, -12],
        ]),
      );
    house(24, -4, 7, 8, 11, 5.5, 1, true);
    house(97, -5, 8, 7.5, 12, 6, 0);
  }
  house(8, -1, 8, 8.5, 8, 6.5, 0, true);
  house(29, 0, 7, 7, 13, 5, 2);
  if (whole) {
    house(54, -1, 9, 9.5, 9, 6.5, 1, true);
    house(76, -1, 7, 7, 10, 5.5, 0);
    bush(51, -1, 3.6);
    bush(98, -1, 4.2);
    bush(103, -1, 3);
  } else {
    poplar(54, -3, 15);
    poplar(59, -2, 11);
    bush(5, -1, 3.2);
  }
  o +=
    ink(
      span(whole ? 7 : 4, (t) =>
        line(
          p([
            [-4 - t * (whole ? 30 : 18), -3],
            [-4 - t * (whole ? 30 : 18), 3 + (t > 0.9 ? 1 : 0)],
          ]),
        ),
      ).join(""),
      0.9,
    ) +
    shape(
      p([
        [6, -3.6],
        [whole ? -36 : -24, -3.6],
        [whole ? -36 : -24, -2],
        [6, -2],
      ]),
      THIN,
      PAPER,
    );
  if (whole)
    o +=
      shape(
        p([
          [-31, 1.5],
          [-29, 4.5],
          [-18, 4.5],
          [-15, 0.9],
          [-19, 2.2],
          [-27, 2.4],
        ]),
        0.6,
        "var(--line)",
      ) +
      ink(
        line(
          p([
            [-33, -3.6],
            [-33, -9],
          ]),
        ) +
          line(
            p([
              [-34, -9],
              [-32, -9],
            ]),
          ),
        0.8,
      );
  const [start] = at(0, 0),
    [end] = at(whole ? 122 : 66, 0),
    l = min(start, end),
    r = max(start, end);
  return `<g>${o}${ink(fine, 0.7)}${ink(span(whole ? 9 : 5, () => `M${fix(mix(l, r, rnd()))} ${fix(y + 3 + rnd() * 9)}h${fix(6 + rnd() * 18)}`).join(""), HAIR, "none", 'opacity=".7"')}</g>`;
}

export { hills, village };
