import { type Point, abs, fix, item, max, sin, sqrt } from "../geometry";
import {
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  ink,
  line,
  place,
  rnd,
  seed,
  shape,
  mirror,
} from "./pen";

function cat(x: number, y: number, s: number) {
  seed(11);
  const at = (q: readonly Point[], d = 1) => place(q, x, y, s, d);
  const torso: Point[] = [
      [0, -72],
      [14, -70],
      [15.5, -64],
      [20, -54],
      [27, -38],
      [33, -22],
      [33, -8],
      [26, 0],
    ],
    skull: Point[] = [
      [0, -91],
      [9, -91],
      [18, -87],
      [21.5, -79],
      [19, -70],
      [12, -64],
      [0, -61.5],
    ];
  const fur = (low: number, high: number, width: (v: number) => number) => {
    let d = "";
    for (let v = low; v < high; v += 3)
      for (let u = -30; u < 31; u += 2.5) {
        const w = width(v);
        if (abs(u) > w - 1.6) continue;
        if (rnd() < (u / w) * 0.5 + 0.42 + 0.42 * sin(v * 0.42 + abs(u) * 0.16))
          d += line(
            at([
              [u, v],
              [u * 1.07 + rnd() - 0.5, v + 3 + rnd() * 2],
            ]),
          );
      }
    return ink(d, HAIR);
  };
  const ear = (d: number) =>
    `<g class="ear ${d < 0 ? "l" : "r"}" style="transform-origin:${fix(x + d * 12 * s)}px ${fix(y - 88 * s)}px">${shape(
      at(
        bend(
          [
            [4.5, -89],
            [10, -96],
            [16.5, -104],
            [18.5, -103.5],
            [20.5, -94],
            [20.5, -83],
          ],
          5,
        ),
        d,
      ),
      MID,
      WASH,
    )}<g class="inner">${shape(
      at(
        [
          [10, -91],
          [16, -100],
          [18, -88],
        ],
        d,
      ),
      0.8,
      SHADE,
    )}</g></g>`;
  const nape = `<g class="nape">${fur(-88, -64, (v) => 21 * sqrt(max(0, 1 - ((v + 77) / 15.5) ** 2)))}</g>`;
  const eye = (d: number) =>
    `${shape(
      at(
        [
          [4, -75.5],
          [8, -78],
          [14.5, -80.5],
          [14.8, -77],
          [11, -74.2],
          [6.5, -73.8],
        ],
        d,
      ),
      0.9,
      "var(--highlight-strong)",
    )}${shape(
      at(
        [
          [7.6, -77.6],
          [11.4, -79.2],
          [11.2, -74.6],
          [8.4, -74.2],
        ],
        d,
      ),
      0,
      "var(--foreground)",
    )}${ink(
      line(
        at(
          [
            [2.8, -75.4],
            [8, -78.6],
            [15.6, -81.6],
          ],
          d,
        ),
      ),
      2,
    )}`;
  const stripes: Point[][] = [
    [
      [-4, -90],
      [-3, -84],
    ],
    [
      [0, -91],
      [0, -83.5],
    ],
    [
      [4, -90],
      [3, -84],
    ],
    [
      [15, -74],
      [20, -75.5],
    ],
    [
      [14.5, -71],
      [19, -71],
    ],
    [
      [-15, -74],
      [-20, -75.5],
    ],
    [
      [-14.5, -71],
      [-19, -71],
    ],
  ];
  const face = `<clipPath id="skull"><path d="${line(at(both(skull)))}Z"/></clipPath><g clip-path="url(#skull)"><g class="face">${shape(
    at(
      bend(
        [
          [0, -73],
          [6, -71],
          [9, -66],
          [5, -62],
          [0, -61],
          [-5, -62],
          [-9, -66],
          [-6, -71],
          [0, -73],
        ],
        5,
      ),
    ),
    0,
    "#fff",
  )}${ink(stripes.map((q) => line(at(q))).join(""), 1.4)}${eye(1)}${eye(-1)}${shape(
    at([
      [-2.6, -71.4],
      [2.6, -71.4],
      [0, -68.8],
    ]),
    0.8,
    "var(--line)",
  )}${ink(
    line(
      at([
        [0, -68.8],
        [0, -67],
      ]),
    ) +
      line(
        at(
          bend(
            [
              [-5, -64.2],
              [-2.6, -66.6],
              [0, -66.8],
              [2.6, -66.6],
              [5, -64.2],
            ],
            4,
          ),
        ),
      ),
    1.1,
  )}</g></g>`;
  const whiskers = `<g class="whiskers">${ink(
    [-1, 1]
      .map((d) =>
        (
          [
            [
              [8, -69],
              [19, -71],
              [30, -69],
            ],
            [
              [8, -67.5],
              [19, -67.5],
              [30, -64],
            ],
            [
              [8, -66],
              [18, -64],
              [27, -59],
            ],
          ] satisfies Point[][]
        )
          .map((q) => line(at(bend(q, 4), d)))
          .join(""),
      )
      .join(""),
    0.7,
  )}</g>`;
  return (
    `<g id="tailart"><path class="t-skin" stroke-width="${MID}" fill="${PAPER}"/><path class="t-bands" stroke="none" fill="var(--line)" opacity=".26"/><path class="t-fur" stroke-width="${HAIR}"/></g>` +
    shape(at(both(torso)), MID, WASH) +
    fur(-62, -2, (v) => {
      const h = bend(torso);
      const i = h.findIndex((q) => q[1] >= v);
      return item(h, max(0, i))[0];
    }) +
    `<g class="head" style="transform-origin:${x}px ${fix(y - 66 * s)}px">${ear(-1) + ear(1) + shape(at(both(skull)), MID, WASH) + nape + face + whiskers}</g>`
  );
}

const both = (half: readonly Point[]) => [...bend(half), ...bend(mirror(half)).toReversed()];

export { cat };
