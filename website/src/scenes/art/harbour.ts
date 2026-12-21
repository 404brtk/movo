import { type Point, PI, abs, cos, fix, last, max, min, mix, round, sin } from "../geometry";
import {
  CUT,
  HAIR,
  MID,
  SHADE,
  WASH,
  along,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  rnd,
  shape,
  span,
  spin,
  stipple,
  tube,
} from "./pen";

function crag(x: number, top: number, water: number, end: number, half: number, cave: number) {
  const dip = (u: number) =>
      9 * sin(u / 150 + 1) +
      4 * sin(u / 46) +
      (u > x + half * 0.5 ? 13 : 0) -
      (u < x - half * 0.62 ? 9 : 0) +
      (u - x) * 0.016,
    beds = [top - 16];
  while (last(beds) < end) beds.push(last(beds) + 12 + rnd() ** 1.6 * 46);
  const reach = (y: number) => {
    const t = (y - top) / (water - top);
    return half + 26 - 64 * t + 20 * sin(t * 7) + (t > 1 ? (t - 1) * 210 : 0);
  };
  const ledge = (d: number) => top + (d < 0 ? 14 : 21);
  const side = (d: number) => {
    let walk = 0;
    return beds
      .flatMap((y, i): Point[] => {
        walk = walk * 0.7 + (rnd() - 0.5) * (rnd() < 0.25 ? 44 : 12);
        const u = x + d * (reach(y) + walk),
          n = (beds[i + 1] ?? end + 40) - y,
          lean = (rnd() - 0.4) * 6;
        return [
          [u, y + dip(u)],
          [u + d * (1 + rnd() * 2.5), y + n * 0.3 + dip(u)],
          [u + d * lean * 0.6, y + n * 0.7 + dip(u)],
          [u + d * (lean - 2), y + n + dip(u)],
        ];
      })
      .filter(([, v]) => v > ledge(d) + 3)
      .map(([u, v], i): Point => (i ? [u, v] : [u - d * 4, ledge(d)]));
  };
  const spring = top + 40 + cave * 0.5,
    noise = () => (rnd() - 0.5) * 7 * min(1, cave / 420),
    crown = spring - top - 34;
  const inner: Point[] = [
    ...span(9, (t): Point => [
      x - cave - (t < 0.5 ? (1 - t * 2) ** 2 * 150 : 0) + noise(),
      mix(end, spring, t),
    ]).slice(0, -1),
    ...span(26, (t): Point => {
      const a = PI * t;
      return [
        x - cave * Math.sign(cos(a)) * abs(cos(a)) ** 0.86 + noise(),
        spring - crown * sin(a) ** 0.6 + noise(),
      ];
    }).slice(0, -1),
    ...span(9, (t): Point => [
      x + cave + (t > 0.5 ? (t * 2 - 1) ** 2 * 150 : 0) + noise(),
      mix(spring, end, t),
    ]),
  ];
  const L = side(-1),
    rightBank = side(1).toReversed(),
    step = (d: number): Point[] => [
      [x + d * (half - 4), ledge(d) - 3],
      [x + d * (half - 12), top - 5],
    ],
    rock = [...L, ...bend(inner, 4), ...rightBank, ...step(1), ...step(-1).toReversed()],
    from = x - half - 330,
    to = x + half + 330;
  const bed = (y: number, p: number, q: number) =>
    line(
      span(max(2, round((q - p) / 14)), (t): Point => {
        const u = mix(p, q, t);
        return [u, y + dip(u) + (rnd() - 0.5) * 1.6];
      }),
    );
  let heavy = "",
    mid = "",
    fine = "";
  beds.forEach((y, i) => {
    const low = max(0, min(1, (y - top) / (water - top))),
      n = (beds[i + 1] ?? y) - y;
    for (let u = from; u < to;) {
      const w = 50 + rnd() * 190,
        d = bed(y, u, u + w);
      if (rnd() < 0.2 + low * 0.4) heavy += d;
      else mid += d;
      if (rnd() < 0.5 + low * 0.3) {
        const c = u + rnd() * w * 0.5,
          l = 30 + rnd() * 90;
        for (let k = 0; k < l; k += 3.1) {
          const len = (5 + rnd() * 6 + low * 5) * sin((PI * k) / l) ** 0.5;
          fine += line([
            [c + k, y + 1 + dip(c + k)],
            [c + k - len * 0.45, y + 1 + len + dip(c + k)],
          ]);
        }
      }
      if (rnd() < 0.28) {
        const j = u + rnd() * w;
        mid += line([
          [j, y + dip(j)],
          [j + noise() * 0.4, y + n * 0.55 + dip(j)],
          [j + noise(), y + n + dip(j)],
        ]);
      }
      u += w + 4 + rnd() * 16;
    }
    for (let v = y + 5; v < y + n - 3; v += 4.2 - low * 1.2)
      for (let u = from + rnd() * 120; u < to; u += 60 + rnd() * 240)
        fine += bed(v, u, u + 16 + rnd() * 80);
  });
  for (const { pts, d, deep } of [
    { pts: inner.slice(2, 16), d: -1, deep: 46 },
    { pts: rightBank.toReversed(), d: -1, deep: 40 },
  ])
    pts.forEach(([u, v], i) => {
      const [u2, v2] = pts[i + 1] ?? [u, v];
      for (let k = 0; k < abs(v2 - v); k += 2.7) {
        const t = k / abs(v2 - v),
          e = mix(u, u2, t),
          l = deep * (0.35 + rnd() * 0.65);
        fine += bed(mix(v, v2, t) - dip(e), min(e, e + d * l), max(e, e + d * l));
      }
    });
  let wet = "";
  const tide: Point[] = [];
  for (let v = water - 27; v < water + 2; v += 2.5)
    for (let u = from + rnd() * 20; u < to; u += 60 + rnd() * 60)
      wet += `M${fix(u)} ${fix(v + sin(u / 30) * 2)}h${fix(40 + rnd() * 50)}`;
  for (let u = from; u < to; u += 8) tide.push([u, water - 29 + sin(u / 30) * 2 + rnd() * 3]);
  return (
    `<clipPath id="crag"><path d="${line(rock)}Z"/></clipPath><g clip-path="url(#crag)">${box(from, top - 30, to - from, end - top + 60, 0, WASH)}${shape([...tide, [to, water + 400], [from, water + 400]], 1, SHADE)}
${ink(fine + wet + stipple(from, water - 48, to - from, 20, 500), HAIR)}${ink(mid, MID)}${ink(heavy, 2)}</g>` +
    shape(rock, CUT, "none")
  );
}

const chain = (points: readonly Point[], k = 1) =>
  ink(
    along(points, 8.6 * k, (x, y, a, i) =>
      i % 2
        ? ""
        : line(spin(oval(0, 0, 7.2 * k, 4 * k), a, x, y)) +
          line(spin(oval(0, 0, 4.6 * k, 1.6 * k), a, x, y)),
    ),
    0.9 * k,
  ) +
  ink(
    along(points, 8.6 * k, (x, y, a, i) =>
      i % 2
        ? line(
            spin(
              [
                [-5 * k, 0],
                [5 * k, 0],
              ],
              a,
              x,
              y,
            ),
          )
        : "",
    ),
    2.8 * k,
  );

const rope = (points: readonly Point[]) =>
  tube(line(points), 2.6) +
  ink(
    along(points, 3.4, (x, y, a) =>
      line(
        spin(
          [
            [-1.6, 1.5],
            [1.6, -1.5],
          ],
          a,
          x,
          y,
        ),
      ),
    ),
    HAIR,
  );

function anchor(x: number, y: number, a: number, fill: string) {
  const p = (q: readonly Point[]) => spin(q, a, x, y),
    s = (q: readonly Point[], w = 1.3) => shape(p(q), w, fill),
    shank: Point[] = [
      [-3.5, 4],
      [-5, 84],
      [5, 84],
      [3.5, 4],
    ];
  const arms: Point[] = [
    ...oval(0, 38, 46, 52, 14, 166, 20),
    [-50, 44],
    ...oval(0, 38, 37, 38, 166, 14, 20),
    [50, 44],
  ];
  const stock: Point[] = [
    [-40, 13],
    [-40, 19],
    [40, 19],
    [40, 13],
  ];
  return (
    ink(line(p(oval(0, -9, 9, 9))), 4) +
    `<g stroke="${fill}">${ink(line(p(oval(0, -9, 9, 9))), 1.4)}</g>` +
    s(arms) +
    s(shank) +
    [-1, 1].map((d) => s(palm(d)) + ink(hatch(p(palm(d)), 60, 2.6, 0.2), HAIR)).join("") +
    s(stock) +
    s(oval(-42, 16, 5, 5)) +
    s(oval(42, 16, 5, 5)) +
    ink(
      hatch(
        p([
          [1, 22],
          [3.4, 22],
          [4.6, 82],
          [1, 82],
        ]),
        90 + a * 57.3,
        1.5,
        0.3,
      ) +
        hatch(p(oval(6, 46, 38, 40, 20, 100).concat(oval(6, 46, 32, 33, 100, 20))), 40, 2.4, 0.2) +
        hatch(
          p([
            [-40, 16.5],
            [40, 16.5],
            [40, 19],
            [-40, 19],
          ]),
          a * 57.3,
          1.4,
          0.5,
        ),
      HAIR,
    )
  );
}

const palm = (d: number): Point[] => [
  [d * 34, 56],
  [d * 38, 30],
  [d * 52, 18],
  [d * 57, 34],
  [d * 48, 60],
];

export { chain, crag, rope, anchor };
