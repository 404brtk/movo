import {
  type Point,
  PI,
  atan2,
  cos,
  fix,
  hypot,
  item,
  last,
  max,
  min,
  mix,
  rand,
  sin,
} from "../geometry";

type Profile = [radius: number, y: number, ring?: number][];

const HAIR = 0.6,
  MID = 1.15,
  CUT = 2.2,
  WASH = "var(--wash)",
  SHADE = "var(--shade)",
  PAPER = "#fff",
  FOAM = 'stroke="#fff"';

let next = rand(5);

const rnd = () => next();

function seed(n: number) {
  next = rand(n);
}

const line = (points: readonly Point[]) =>
  "M" + points.map(([x, y]) => `${fix(x)} ${fix(y)}`).join("L");

const ink = (d: string, width = MID, fill = "none", more = "") =>
  `<path d="${d}" stroke-width="${width}" fill="${fill}" ${more}/>`;

const shape = (points: readonly Point[], width = MID, fill = PAPER) =>
  ink(line(points) + "Z", width, fill);

const quad = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

const box = (x: number, y: number, w: number, h: number, width?: number, fill?: string) =>
  shape(quad(x, y, w, h), width, fill);

const span = <T>(n: number, f: (t: number, i: number) => T) =>
  Array.from({ length: n + 1 }, (_, i) => f(i / n, i));

const oval = (x: number, y: number, rx: number, ry: number, from = 0, to = 360, n = 28) =>
  span(n, (t): Point => {
    const a = (mix(from, to, t) * PI) / 180;
    return [x + rx * cos(a), y + ry * sin(a)];
  });

const place = (points: readonly Point[], x: number, y: number, s = 1, flip = 1) =>
  points.map(([px, py]): Point => [x + px * s * flip, y + py * s]);

const tube = (d: string, width: number) =>
  ink(d, width + 2) + ink(d, width, "none", 'stroke="#fff"');

function bend(points: readonly Point[], n = 7): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = item(points, max(0, i - 1)),
      b = item(points, i),
      c = item(points, i + 1),
      d = item(points, min(points.length - 1, i + 2));
    for (let k = 0; k < n; k++) {
      const t = k / n,
        f = (j: 0 | 1) =>
          0.5 *
          (2 * b[j] +
            (c[j] - a[j]) * t +
            (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
            (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  return [...out, last(points)];
}

function hatch(points: readonly Point[], degrees: number, gap: number, loose = 0.25) {
  const a = (degrees * PI) / 180,
    c = cos(a),
    s = sin(a),
    turned = points.map(([x, y]): Point => [x * c + y * s, y * c - x * s]),
    ys = turned.map((p) => p[1]);
  let d = "";
  for (let y = min(...ys) + gap * 0.6; y < max(...ys); y += gap * (0.85 + rnd() * 0.3)) {
    const xs: number[] = [];
    turned.forEach(([x1, y1], i) => {
      const [x2, y2] = item(turned, (i + 1) % turned.length);
      if (y1 > y !== y2 > y) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    });
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const from = item(xs, i),
        to = item(xs, i + 1),
        trim = (to - from) * loose * rnd(),
        p = from + (rnd() < 0.4 ? trim : 0),
        q = to - trim;
      d += line([
        [p * c - y * s, p * s + y * c],
        [q * c - y * s, q * s + y * c],
      ]);
    }
  }
  return d;
}

const stipple = (x: number, y: number, w: number, h: number, n: number) =>
  span(n, () => `M${fix(x + rnd() * w)} ${fix(y + rnd() * h)}h.1`).join("");

function round3d(x0: number, H: number, k = 0.085) {
  const at = (r: number, degrees: number, y: number): Point => {
    const a = (degrees * PI) / 180;
    return [x0 + r * sin(a), y - (((H - y) * k * r) / 130) * cos(a)];
  };
  const arc = (r: number, y: number, from = -90, to = 90, n = 24) =>
    span(n, (t) => at(r, mix(from, to, t), y));
  const band = (r0: number, y0: number, r1: number, y1: number, width = MID, fill = PAPER) =>
    shape([...arc(r0, y0), ...arc(r1, y1).toReversed()], width, fill);
  const sweep = (
    r0: number,
    y0: number,
    r1: number,
    y1: number,
    from: number,
    to: number,
    n: number,
    loose = 0.3,
  ) =>
    span(n, (t) => {
      const a = mix(from, to, 1 - (1 - t) ** 1.5),
        p = rnd() * loose * 0.5,
        q = 1 - rnd() * loose;
      return line([at(mix(r0, r1, p), a, mix(y0, y1, p)), at(mix(r0, r1, q), a, mix(y0, y1, q))]);
    }).join("");
  const turned = (profile: Profile, width = MID, fill = PAPER, shade = 9, soft = false) => {
    const side = (d: number) => {
      const p = profile.map(([r, y]): Point => [x0 + d * r, y]);
      return soft ? bend(p, 4) : p;
    };
    let out = shape([...side(-1), ...side(1).toReversed()], width, fill);
    profile.forEach(([r, y, ring], i) => {
      if (ring) out += ink(line(arc(r, y)), ring);
      if (i && shade) {
        const [r0, y0] = item(profile, i - 1);
        out += ink(sweep(r0, y0, r, y, 28, 86, shade, 0.35), HAIR);
      }
    });
    return out;
  };
  return { at, arc, band, sweep, turned };
}

function rod(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  w: number,
  turned?: readonly number[],
) {
  const a = atan2(y2 - y1, x2 - x1),
    n = turned ?? [w, w],
    long = hypot(x2 - x1, y2 - y1),
    side = (k: number) =>
      n.map((v, i): Point => {
        const t = (i / (n.length - 1)) * long;
        return [x1 + cos(a) * t - ((sin(a) * v) / 2) * k, y1 + sin(a) * t + ((cos(a) * v) / 2) * k];
      });
  const left = bend(side(1), 4),
    right = bend(side(-1), 4),
    mid = bend(side(-0.45), 4);
  return shape([...left, ...right.toReversed()]) + ink(line(mid), HAIR);
}

const mirror = (points: readonly Point[]) => points.map(([x, y]): Point => [x * -1, y]);

const spin = (points: readonly Point[], a: number, x: number, y: number) =>
  points.map(([u, v]): Point => [x + u * cos(a) - v * sin(a), y + u * sin(a) + v * cos(a)]);

function along(
  points: readonly Point[],
  step: number,
  draw: (x: number, y: number, angle: number, index: number) => string,
) {
  let o = "",
    left = 0,
    i = 0;
  for (let k = 1; k < points.length; k++) {
    const [x1, y1] = item(points, k - 1),
      [x2, y2] = item(points, k),
      long = hypot(x2 - x1, y2 - y1),
      a = atan2(y2 - y1, x2 - x1);
    for (; left < long; left += step)
      o += draw(mix(x1, x2, left / long), mix(y1, y2, left / long), a, i++);
    left -= long;
  }
  return o;
}

const sample = (points: readonly Point[], step: number) => {
  const even: Point[] = [];
  along(points, step, (x, y) => {
    even.push([x, y]);
    return "";
  });
  return even;
};

export type { Profile };
export {
  CUT,
  FOAM,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  along,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  mirror,
  place,
  quad,
  rnd,
  rod,
  round3d,
  sample,
  seed,
  shape,
  span,
  spin,
  stipple,
  tube,
};
