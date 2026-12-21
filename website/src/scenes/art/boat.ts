import {
  type Point,
  PI,
  abs,
  atan2,
  clamp,
  cos,
  fix,
  item,
  max,
  min,
  mix,
  sin,
  svg,
} from "../geometry";
import { chain } from "./harbour";
import {
  CUT,
  FOAM,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  quad,
  rnd,
  seed,
  shape,
  span,
  tube,
} from "./pen";

const WATERLINE = 188,
  BOW = { x: 450, y: 90 },
  STERN = { x: 83, y: 121 };

const arch = (a: Point, b: Point, c: Point, t: number): Point => {
  const at = (i: 0 | 1) => (1 - t) ** 2 * a[i] + 2 * (1 - t) * t * b[i] + t * t * c[i];
  return [at(0), at(1)];
};

const hull = (t: number, k: number): Point => {
  const a = arch([70, 92], [250, 142], [505, 44], t),
    b = arch([112, 203], [265, 248], [436, 204], t);
  return [
    mix(a[0], b[0], k) + 13 * sin(PI * clamp(k, 0, 1)) * t ** 5,
    mix(a[1], b[1], Math.sign(k) * abs(k) ** 0.92),
  ];
};

const strake = (k: number, from = 0, to = 1, n = 34) => span(n, (t) => hull(mix(from, to, t), k));

function brush(points: readonly Point[], width: number, map: (u: number, v: number) => Point) {
  const left: Point[] = [],
    right: Point[] = [];
  points.forEach(([u, v], i) => {
    const a = item(points, max(0, i - 1)),
      b = item(points, min(points.length - 1, i + 1)),
      d = atan2(b[1] - a[1], b[0] - a[0]),
      w = width * (0.43 + 0.1 * abs(sin(d - 0.5)) + (rnd() - 0.5) * 0.035);
    left.push(map(u - sin(d) * w, v + cos(d) * w));
    right.push(map(u + sin(d) * w, v - cos(d) * w));
  });
  return line([...left, ...right.toReversed()]) + "Z";
}

function painted(t0: number, k0: number, tall: number) {
  const strokes: Point[][] = [
    [
      [0, -0.02],
      [0.01, 0.5],
      [0, 1.02],
    ],
    hump(0.01),
    hump(0.51),
    ring(1.32),
    [
      [2.46, 0.02],
      [2.63, 0.5],
      [2.82, 1],
    ],
    [
      [2.82, 1],
      [3.02, 0.5],
      [3.2, -0.03],
    ],
    ring(3.38),
  ];
  return `<path d="${strokes.map((s) => brush(s.length < 4 ? bend(s, 8) : s, 0.215, (u, v) => hull(t0 + (u * tall) / 452, k0 + (v * tall) / 112))).join("")}" fill="oklch(.3 .115 262)" stroke="none" fill-rule="nonzero"/>`;
}

function interior(far: readonly Point[]) {
  let o = "",
    d = "";
  o +=
    shape(
      bend(
        [
          [76, 112],
          [62, 118],
          [60, 150],
          [54, 196],
          [60, 214],
          [104, 214],
          [106, 204],
        ],
        4,
      ).concat([[76, 112]]),
      MID,
      WASH,
    ) +
    ink(
      hatch(
        [
          [62, 122],
          [78, 122],
          [100, 208],
          [60, 208],
        ],
        82,
        3.4,
        0.5,
      ),
      HAIR,
    );
  o +=
    shape([...far, ...strake(0).toReversed()], MID, SHADE) +
    ink(hatch([...far, ...strake(0).toReversed()], 4, 3, 0.3), HAIR);
  for (let t = 0.09; t < 0.93; t += 0.052) {
    const [x, y] = rim(t),
      [a, b] = hull(t, 0);
    if (b - y > 5)
      d +=
        line([
          [x, y + 1],
          [a + 1, b],
        ]) +
        line([
          [x + 4, y + 1],
          [a + 5, b],
        ]);
  }
  o += ink(d, 0.9);
  for (const t of [0.2, 0.53]) {
    const q = [rim(t), rim(t + 0.05), hull(t + 0.058, 0), hull(t - 0.004, 0)];
    o += shape(q, MID, PAPER) + ink(hatch(q, 74, 2.6, 0.4), HAIR);
  }
  o +=
    tube("M14 78L392 92", 4) +
    shape(
      bend(
        [
          [26, 73],
          [12, 70],
          [-30, 66],
          [-40, 73],
          [-32, 81],
          [10, 83],
          [26, 82],
        ],
        4,
      ),
      MID,
      PAPER,
    ) +
    ink("M-34 74L22 78M-26 70L8 74M-26 78L4 80", HAIR) +
    box(96, 78, 13, 7, HAIR, SHADE);
  return o;
}

function cargo() {
  let o = "";
  let at = 142;
  const row: [w: number, h: number, fill: string][] = [
    [17, 62, PAPER],
    [13, 52, WASH],
    [20, 69, PAPER],
    [12, 57, SHADE],
    [16, 64, WASH],
    [19, 55, PAPER],
    [13, 66, SHADE],
    [18, 60, PAPER],
  ];
  row.forEach(([w, h, fill], i) => {
    const y = 121,
      top = y - h,
      q: Point[] = [
        [at, y],
        [at, top + 2],
        [at + 2, top],
        [at + w - 2, top],
        [at + w, top + 2],
        [at + w, y],
      ],
      strip = (v: number) => `M${at} ${fix(top + v)}h${w}`;
    o +=
      shape(q, MID, fill) +
      ink(hatch(quad(at + w * 0.68, top + 3, w * 0.3, h - 4), 90, 1.7, 0.4), HAIR) +
      ink(strip(6) + strip(8.5) + strip(h * 0.62), 0.8);
    if (i % 3 !== 1)
      o +=
        box(at + 3, top + 13, w - 6, 13, HAIR, fill === PAPER ? "var(--highlight)" : PAPER) +
        ink(`M${at + 5} ${top + 17.5}h${fix(w - 10)}M${at + 5} ${top + 21}h${fix(w - 12)}`, HAIR);
    at += w + 0.6;
  });
  const last: Point[] = [
    [at + 23, 121],
    [at + 4, 67],
    [at + 16, 62],
    [at + 38, 121],
  ];
  o +=
    shape(last, MID, WASH) +
    ink(
      line([
        [at + 9, 79],
        [at + 22, 74],
      ]) +
        line([
          [at + 11, 84],
          [at + 24, 79],
        ]) +
        hatch(
          [
            [at + 33, 119],
            [at + 13, 64],
            [at + 16, 63],
            [at + 37, 119],
          ],
          70,
          1.8,
          0.4,
        ),
      HAIR,
    );
  o += ink(`M225 56v-5h6v16l-3 -3 -3 3z`, 0.9, "var(--primary)");
  return o;
}

function deckGear() {
  let o = "";
  for (let i = 0; i < 5; i++)
    o +=
      tube(line(oval(341 + (i % 2) * 2, 101 - i * 4.6, 27 - i * 0.8, 7, 0, 360, 30)), 3) +
      ink(
        line(oval(341, 101 - i * 4.6, 27 - i * 0.8, 7, 10, 170, 12)),
        HAIR,
        "none",
        'stroke-dasharray="2 2.6"',
      );
  o += tube(
    line(
      bend([
        [366, 88],
        [380, 94],
        [386, 112],
      ]),
    ),
    3,
  );
  o +=
    tube("M412 92V-6", 3.4) +
    tube(
      line(
        bend([
          [412, 0],
          [420, -11],
          [434, -9],
          [437, 2],
        ]),
      ),
      2,
    ) +
    ink("M407 60h10M407 66h10", 1.2);

  o += light(437, 5);
  return o;
}

const between = (points: readonly Point[], n: number, t: number): Point => {
  const [x1, y1] = item(points, n),
    [x2, y2] = item(points, n + 1);
  return [mix(x1, x2, t), mix(y1, y2, t)];
};

function hullSide(side: readonly Point[], planks: readonly number[]) {
  let o = "",
    d = "";
  o += shape(side, CUT);
  planks.slice(1).forEach((k) => {
    const a = strake(k - 0.045),
      b = strake(k);
    for (let n = 1; n < 34; n++)
      for (const t of [0, 0.5])
        if (rnd() < 0.28 + (n / 38) ** 2) {
          const [ax, ay] = between(a, n, t),
            [bx, by] = between(b, n, t);
          d += line([
            [ax + 3, ay + rnd() * 2],
            [bx, by - 0.6],
          ]);
        }
  });
  o += ink(d, HAIR);
  o +=
    ink(
      hatch([...strake(0.05, 0.74, 1, 10), ...strake(0.7, 0.74, 1, 10).toReversed()], 66, 3.6, 0.5),
      HAIR,
    ) +
    ink(
      hatch([...strake(0.12, 0.02, 0.1, 4), ...strake(0.7, 0.02, 0.1, 4).toReversed()], 80, 3, 0.4),
      HAIR,
    );
  o += `<clipPath id="side"><path d="${line(side)}Z"/></clipPath><g clip-path="url(#side)"><path d="M40 ${WATERLINE - 9}H520V260H40z" fill="var(--primary)" stroke="none"/><path d="M40 ${WATERLINE - 12}H520" stroke-width="2.4" stroke="#fff"/><path d="M40 ${WATERLINE - 14}H520M40 ${WATERLINE - 9.5}H520" stroke-width=".9"/></g>`;
  o += painted(0.185, 0.185, 29);
  o +=
    ink(
      planks
        .slice(1, -1)
        .map((k) => line(strake(k)))
        .join(""),
      MID,
    ) + ink(line(strake(0.302, 0.17, 0.42, 12)), 0.8, "none", 'stroke="#fff" opacity=".75"');
  d = "";
  planks.slice(0, 6).forEach((k, i) => {
    for (let t = 0.07 + (i % 2) * 0.035; t < 0.95; t += 0.07)
      d +=
        "M" +
        hull(t, k + 0.115)
          .map(fix)
          .join(" ") +
        "h.1";
  });
  o += ink(d, 1.1, "none", 'opacity=".75"');
  o +=
    shape([...strake(-0.04), ...strake(0.045).toReversed()], 1.7) + ink(line(strake(0.012)), HAIR);
  return o;
}

function fittings(links: number) {
  let o = "";
  o +=
    shape(post(1, -2, 15, 12), 1.7, WASH) +
    ink(hatch(post(1, 7, 15, 10), 72, 2.4, 0.25), HAIR) +
    shape(post(0, -13, 2, 9), 1.7, WASH) +
    ink(hatch(post(0, -12, -6, 6), 80, 2.6, 0.3), HAIR);
  for (const k of [0.16, 0.5]) {
    const p = hull(0, k);
    o += box(p[0] - 17, p[1] - 3, 20, 6, MID, SHADE);
  }
  for (const k of [0.1, 0.46]) {
    const p = hull(1, k);
    o += shape(
      [
        [p[0] - 9, p[1] - 3],
        [p[0] + 15, p[1] - 1],
        [p[0] + 14, p[1] + 5],
        [p[0] - 10, p[1] + 3],
      ],
      MID,
      SHADE,
    );
  }
  for (const t of [0.56, 0.73]) {
    const [x, y] = hull(t, 0),
      q = bend(
        [
          [x, y + 22],
          [x + 7, y + 28],
          [x + 8, y + 50],
          [x, y + 59],
          [x - 8, y + 50],
          [x - 7, y + 28],
          [x, y + 22],
        ],
        5,
      );
    o +=
      tube(`M${fix(x)} ${fix(y - 4)}V${fix(y + 24)}`, 1.8) +
      ink(`M${fix(x - 4)} ${fix(y - 4)}h8`, 2.4) +
      shape(q, MID, PAPER) +
      ink(
        hatch(q, 38, 4.4, 0) +
          hatch(q, -38, 4.4, 0) +
          hatch(
            q.map(([a, b]) => [max(a, x + 2), b]),
            90,
            1.6,
            0.2,
          ),
        HAIR,
      );
  }
  o +=
    ink(line(oval(STERN.x - 20, STERN.y, 5, 6)), 2.2) +
    tube(line(oval(STERN.x - 24, STERN.y + 1, 4, 5)), 2.4);
  o +=
    shape(oval(BOW.x, BOW.y, 9.5, 8), MID, PAPER) +
    shape(oval(BOW.x, BOW.y, 6, 5), 1, "var(--line)") +
    ink(`M${BOW.x + 2} ${BOW.y + 6}V${WATERLINE - 14}`, 13, "none", 'stroke="#fff" opacity=".9"') +
    chain(
      bend(
        [
          [BOW.x, BOW.y + 1],
          [BOW.x + 2, BOW.y + 9],
          [BOW.x + 2.5, BOW.y + 30],
          [BOW.x + 2, WATERLINE + 22],
        ],
        14,
      ),
      links,
    ) +
    ink(line(oval(BOW.x, BOW.y, 9.5, 8, 190, 350)), 1.8);
  return o;
}

function boat(links = 1) {
  seed(6);
  const planks = [0, 0.145, 0.29, 0.435, 0.58, 0.72, 0.86, 1],
    far = span(34, rim),
    side = [...strake(0), ...span(12, (k) => hull(1, k)), ...strake(1).toReversed()];
  const o = interior(far) + cargo() + deckGear() + hullSide(side, planks) + fittings(links);
  const ripple = `M34 ${WATERLINE + 7}q16 -4 32 0t32 0M452 ${WATERLINE + 6}q18 -4 36 0t36 0M120 ${WATERLINE + 15}q30 -4 60 0t60 0M300 ${WATERLINE + 12}q24 -4 48 0t48 0`;
  return svg(
    560,
    232,
    `<clipPath id="dry"><path d="M-80 -80H640V${WATERLINE}H-80z"/></clipPath><clipPath id="wet"><path d="M-80 ${WATERLINE}H640V290H-80z"/></clipPath>
<g clip-path="url(#wet)" opacity=".3"><g class="bob">${
      shape(side, CUT, WASH) +
      ink(
        planks
          .slice(4, -1)
          .map((k) => line(strake(k)))
          .join(""),
        MID,
      )
    }</g></g><g clip-path="url(#dry)"><g class="bob">${o}</g></g>${ink(ripple, 1.4, "none", FOAM)}`,
  );
}

const post = (t: number, a: number, b: number, lean: number): Point[] => [
  [hull(t, 0)[0] + a, hull(t, 0)[1] - lean],
  ...span(10, (k): Point => {
    const p = hull(t, k);
    return [p[0] + a, p[1]];
  }),
  ...span(10, (k): Point => {
    const p = hull(t, 1 - k);
    return [p[0] + b, p[1] + 2];
  }),
  [hull(t, 0)[0] + b, hull(t, 0)[1] - lean - 2],
];

const light = (x: number, y: number) =>
  ink(line(oval(x, y, 4, 5, 180, 360)), 1.2) +
  shape(
    [
      [x - 9, y + 9],
      [x, y + 1],
      [x + 9, y + 9],
    ],
    MID,
    "var(--line)",
  ) +
  shape(
    [
      [x - 7, y + 9],
      [x + 7, y + 9],
      [x + 9, y + 29],
      [x - 9, y + 29],
    ],
    MID,
    "var(--highlight-strong)",
  ) +
  ink(`M${x} ${y + 9}v20M${x - 8} ${y + 19}h16`, HAIR) +
  shape(
    bend(
      [
        [x, y + 14],
        [x + 2.6, y + 21],
        [x, y + 25],
        [x - 2.6, y + 21],
        [x, y + 14],
      ],
      4,
    ),
    0.8,
    PAPER,
  ) +
  box(x - 11, y + 29, 22, 4, MID, WASH);

const rim = (t: number): Point => {
  const [x, y] = hull(t, 0);
  return [x, y - 17 * sin(PI * t) ** 0.8];
};

const hump = (x: number) =>
  bend(
    [
      [x, 0.46],
      [x + 0.07, 0.2],
      [x + 0.25, 0.05],
      [x + 0.44, 0.14],
      [x + 0.5, 0.4],
      [x + 0.5, 1.02],
    ],
    6,
  );

const ring = (x: number) => oval(x + 0.46, 0.52, 0.4, 0.44, -80, 290, 34);

export { WATERLINE, BOW, STERN, boat };
