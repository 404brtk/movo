import { type Point, $, PI, abs, clamp, cos, fix, max, min, mix, sin, sqrt } from "../geometry";
import {
  HAIR,
  MID,
  PAPER,
  WASH,
  hatch,
  ink,
  line,
  oval,
  place,
  rnd,
  round3d,
  shape,
  span,
  tube,
} from "./pen";

type LanternPen = ReturnType<typeof lanternPen>;

const LENS = { r: 57, low: 127, high: 243, belt: 34 };

let eye: { x: number; y: number; s: number } | undefined,
  lensPaths:
    | {
        disc: SVGPathElement;
        rings: SVGPathElement;
        core: SVGPathElement;
        glint: SVGPathElement;
        frames: SVGPathElement;
      }
    | undefined,
  lastLensAngle = Number.NaN;

function lanternPen(x0: number, D: number, s: number, H: number) {
  const solid = round3d(x0, H),
    y = (u: number) => D - u * s;
  return {
    y,
    at: (r: number, a: number, u: number) => solid.at(r * s, a, y(u)),
    arc: (r: number, u: number, a?: number, b?: number, n?: number) =>
      solid.arc(r * s, y(u), a, b, n),
    band: (r0: number, u0: number, r1: number, u1: number, width?: number, fill?: string) =>
      solid.band(r0 * s, y(u0), r1 * s, y(u1), width, fill),
    sweep: (
      r0: number,
      u0: number,
      r1: number,
      u1: number,
      from: number,
      to: number,
      n: number,
      loose?: number,
    ) => solid.sweep(r0 * s, y(u0), r1 * s, y(u1), from, to, n, loose),
  };
}

function lantern(x0: number, D: number, s: number, H: number) {
  const pen = lanternPen(x0, D, s, H),
    { y, at, arc, band, sweep } = pen;
  let o = "",
    d = "";
  o +=
    shape(arc(236, 0, 90, 270), HAIR, WASH) +
    ink(
      span(26, (t) => line([at(96, mix(94, 266, t), 0), at(236, mix(94, 266, t), 0)])).join(""),
      HAIR,
      "none",
      'opacity=".5"',
    );
  for (let a = 93; a < 268; a += 4.35) d += line([at(232, a, 0), at(232, a, 45)]);
  o +=
    ink(d, HAIR) +
    ink(
      span(6, (t) => line([at(232, mix(93, 267, t), 0), at(232, mix(93, 267, t), 47)])).join(""),
      2,
    ) +
    ink(line(arc(232, 24, 92, 268)), HAIR) +
    tube(line(arc(232, 46, 91, 269)), 2);
  o +=
    band(104, 5, 104, 13) +
    band(100, 13, 100, 78) +
    ink(sweep(100, 14, 100, 77, 24, 87, 26) + sweep(100, 14, 100, 77, -88, -78, 3), HAIR);
  o += ink([-64, -40, 34, 60].map((a) => line([at(100, a, 13), at(100, a, 78)])).join(""), HAIR);
  for (const a of [-67, -61, -43, -37, 31, 37])
    o += ink(
      span(7, (t) => line([at(100, a, 18 + t * 55), at(100, a + 0.4, 18 + t * 55)])).join(""),
      1.5,
    );
  const door = (w: number, top: number, low: number) => [
    at(100, -w, low),
    ...span(12, (t) => {
      const b = t * PI;
      return at(100, -w * cos(b), top + w * 0.42 * sin(b));
    }),
    at(100, w, low),
  ];
  o +=
    shape(door(17, 52, 11), MID) +
    shape(door(14, 51, 11), MID, WASH) +
    ink(
      hatch(
        door(14, 51, 11).map(([x, v]): Point => [min(x, x0 - 4 * s), v]),
        90,
        2.4,
        0.2,
      ),
      HAIR,
    );
  o +=
    ink(
      line([at(100, 0, 11), at(100, 0, 56)]) +
        line([at(100, -13, 38), at(100, 13, 38)]) +
        line([at(100, -13, 22), at(100, 13, 22)]),
      HAIR,
    ) + ink(line(oval(...at(100, 3.6, 31), 1.6, 1.6)), MID);
  for (const a of [-52, 47])
    o +=
      shape(oval(...at(100, a, 52), 6 * s * cos((a * PI) / 180), 6 * s), MID, WASH) +
      ink(hatch(oval(...at(100, a, 52), 5 * s * cos((a * PI) / 180), 5 * s), 0, 2.2, 0.1), HAIR);
  o +=
    band(109, 77, 109, 83) +
    band(105, 83, 105, 89) +
    ink(sweep(109, 77, 109, 83, 30, 86, 14, 0.1), HAIR);
  o +=
    band(100, 88, 100, 262, MID) +
    ink(sweep(99, 92, 99, 258, 62, 88, 10, 0.5), HAIR, "none", 'opacity=".55"');
  const { glass, turning } = optic(pen, s);
  eye = { x: x0, y: y(175), s };
  lensPaths = undefined;
  lastLensAngle = Number.NaN;
  o += glass;
  const bar = (k: number, dir: number) =>
      line(
        span(18, (t): Point => [k + dir * t * 2, t])
          .filter(([a]) => abs(a * 36) <= 90.1)
          .map(([a, t]) => at(101, a * 36, 89 + t * 170)),
      ),
    net = span(10, (_, i) =>
      [1, -1]
        .map((dir) => bar(i - 4.5, dir))
        .filter((path) => path.split("L").length > 2)
        .join(""),
    ).join("");
  const lens = turning + ink(net, 3.4 * s, "none", 'stroke="#fff"') + ink(net, 1.15 * s);
  o += ink(
    line([at(101, -90, 88), at(101, -90, 262)]) + line([at(101, 90, 88), at(101, 90, 262)]),
    2,
  );
  o += band(105, 260, 105, 267) + band(116, 267, 120, 279) + band(112, 279, 112, 285);
  o +=
    ink(
      span(34, (t) => line([at(106, mix(-86, 86, t), 261), at(106, mix(-86, 86, t), 266)])).join(
        "",
      ) + sweep(117, 268, 120, 278, 22, 87, 24, 0.1),
      HAIR,
    ) + ink(line(arc(118, 271)), HAIR);
  const rib = (a: number) => span(20, (t) => at(domeRadius(t), a, domeHeight(t)));
  o += shape([...rib(-90), ...rib(90).toReversed(), ...arc(110, 285).toReversed()]);
  d = "";
  for (let t = 0.02; t < 0.99; t += 0.018 + t * 0.01)
    for (const [a, b] of [
      [22.5, 45],
      [45, 67.5],
      [67.5, 89],
    ] as const)
      d += line(
        arc(
          domeRadius(t),
          domeHeight(t),
          a + 2 + rnd() * (a < 20 ? 18 : a < 40 ? 9 : 2),
          b - 1.5,
          8,
        ),
      );
  for (let a = 49; a < 88; a += 3.2) d += line(rib(a).slice((rnd() * 3) | 0, 11 + rnd() * 7));
  o +=
    ink(d, HAIR) +
    [-68, -45, -22.5, 0, 22.5, 45, 68].map((a) => tube(line(rib(a)), 1.3 * s)).join("");
  o +=
    band(23, 371, 23, 376) +
    band(19, 376, 19, 391) +
    ink(
      span(5, (t) => line(arc(19, mix(378, 390, t)))).join("") +
        sweep(19, 376, 19, 391, 10, 86, 8, 0.1),
      HAIR,
    );
  o +=
    band(28, 391, 28, 395) +
    band(27, 395, 8, 409) +
    ink(sweep(27, 395, 8, 409, 8, 86, 12, 0.3), HAIR);
  const bx = x0,
    by = y(422);
  o +=
    shape(oval(bx, by, 14 * s, 14 * s)) +
    ink(
      span(9, (t) =>
        line(oval(bx, by, 14 * s * mix(0.15, 0.96, t), 13.6 * s, -62 + t * 8, 74 - t * 6, 10)),
      ).join(""),
      HAIR,
    ) +
    ink(line(oval(bx, by, 14 * s, 3 * s, 0, 180)), HAIR);
  o +=
    ink(`M${x0} ${y(436)}V${y(490)}M${x0 - 4} ${y(440)}h8`, 1.6) +
    shape(
      place(
        [
          [-30, 0],
          [-22, -4],
          [-22, -1.2],
          [20, -1.2],
          [31, -8],
          [28, 0],
          [31, 8],
          [20, 1.2],
          [-22, 1.2],
          [-22, 4],
        ],
        x0,
        y(466),
        s,
      ),
      MID,
      WASH,
    );
  return { art: o, lens };
}

const lensAt = (u: number) => {
  const d = max(0, abs(u - 175) - LENS.belt),
    far = u > 175 ? LENS.high - 175 - LENS.belt : 175 - LENS.belt - LENS.low;
  return LENS.r * sqrt(1 - (d / far) ** 2 * (u > 175 ? 0.74 : 0.5));
};

const cog = (x: number, y: number, r: number, n: number) =>
  shape(
    span(n * 4, (t, i): Point => {
      const a = t * 2 * PI,
        q = r * (i % 4 < 2 ? 1 : 0.8);
      return [x + q * cos(a), y + q * sin(a)];
    }),
    0.8,
    WASH,
  ) + ink(line(oval(x, y, r * 0.3, r * 0.3, 0, 360, 10)), 0.8);

function optic({ at, band, arc, sweep }: LanternPen, s: number) {
  let o =
    band(38, 88, 38, 93) +
    band(32, 93, 32, 110) +
    ink(sweep(32, 94, 32, 109, 20, 86, 12, 0.2), HAIR);
  const [gx, gy] = at(32, -8, 101.5);
  o +=
    shape(oval(gx, gy, 13 * s, 6.6 * s), 1, PAPER) +
    cog(gx - 4.5 * s, gy, 5.2 * s, 9) +
    cog(gx + 5 * s, gy + 0.6 * s, 3.8 * s, 7);
  o +=
    band(47, 110, 47, 115) +
    ink(
      span(22, (t) =>
        line(
          oval(
            ...at(44, mix(-78, 78, t), 117),
            1.5 * s * cos((mix(-78, 78, t) * PI) / 180) + 0.3,
            1.6 * s,
            0,
            360,
            8,
          ),
        ),
      ).join(""),
      0.8,
    ) +
    band(49, 119, 49, 124, MID, WASH) +
    ink(sweep(49, 119, 49, 124, 24, 86, 14, 0.1), HAIR);
  const ring = (u: number, h: number, fill: string) =>
      band(lensAt(u), u, lensAt(u + h), u + h, 0.9, fill),
    side = (d: number) =>
      span(40, (t) => {
        const u = mix(LENS.low, LENS.high, t);
        return at(lensAt(u), d * 90, u);
      });
  o += shape([...side(-1), ...side(1).toReversed()], 0, "var(--highlight)");
  for (let u = LENS.low, i = 0; u < 175 - LENS.belt - 1; u += 7, i++)
    o += ring(u, 7, i % 2 ? PAPER : "var(--highlight)");
  for (let u = 175 + LENS.belt, i = 0; u < LENS.high - 4; u += 8.4, i++)
    o += ring(u, 8.4, i % 2 ? "var(--highlight)" : PAPER);
  o += band(LENS.r, 175 - LENS.belt, LENS.r, 175 + LENS.belt, MID, PAPER);
  const drum =
    `<clipPath id="drum"><path d="${line([...arc(LENS.r - 0.8, 175 - LENS.belt + 0.6), ...arc(LENS.r - 0.8, 175 + LENS.belt - 0.6).toReversed()])}Z"/></clipPath><g clip-path="url(#drum)">` +
    `<path id="disc" stroke-width="1.15" fill="var(--highlight)"/><path id="rings" stroke-width=".95"/><path id="core" stroke-width="1.15" fill="var(--primary)"/><path id="glint" stroke="none" fill="#fff"/></g>` +
    `<path id="frames" stroke-width="${fix(1.1 * s)}"/>` +
    ink(sweep(LENS.r, 176 - LENS.belt, LENS.r, 174 + LENS.belt, 70, 88, 4, 0.2), HAIR);
  return {
    glass: o,
    turning: drum + band(30, 241, 27, 247, MID, WASH) + band(9, 247, 7, 253, MID),
  };
}

function turnLens(angle: number) {
  if (!eye) throw new Error("The lantern is turned before it is drawn");
  if (abs(angle - lastLensAngle) < 0.0015 && lensPaths?.disc.isConnected) return;
  lastLensAngle = angle;
  if (!lensPaths || !lensPaths.disc.isConnected) {
    lensPaths = {
      disc: $("disc", SVGPathElement),
      rings: $("rings", SVGPathElement),
      core: $("core", SVGPathElement),
      glint: $("glint", SVGPathElement),
      frames: $("frames", SVGPathElement),
    };
  }
  const { x, y, s } = eye,
    lead = (cos(angle) * 52 * PI) / 180,
    r = LENS.r - 0.8;
  const across = (a: number) => x + sin(clamp(a, -PI / 2, PI / 2)) * r * s;
  const circle = (size: number, middle = lead, u = 0) =>
    line(
      span(24, (t): Point => [
        across(middle + (size * cos(t * 2 * PI)) / r),
        y - (u + size * sin(t * 2 * PI)) * s,
      ]),
    );
  lensPaths.disc.setAttribute("d", circle(31));
  lensPaths.rings.setAttribute(
    "d",
    [17, 24, 41, 53, 67].map((size) => circle(size)).join("") +
      [53, 67].map((size) => circle(size, lead - PI)).join(""),
  );
  lensPaths.core.setAttribute("d", circle(10.5));
  lensPaths.glint.setAttribute("d", circle(2.9, lead - 3.2 / r, 3.6));
  const seam = across(lead - PI / 2);
  lensPaths.frames.setAttribute(
    "d",
    `M${fix(seam)} ${fix(y - LENS.belt * s)}V${fix(y + LENS.belt * s)}`,
  );
}

const domeRadius = (t: number) => 20 + 90 * cos((t * PI) / 2) ** 0.82;

const domeHeight = (t: number) => 285 + 88 * sin((t * PI) / 2);

export { lantern, turnLens };
