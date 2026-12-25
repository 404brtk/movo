import { BOW, STERN, WATERLINE } from "./art/boat";
import { buoy } from "./art/buoy";
import { hills, village } from "./art/coast";
import { desk, laptop, socket } from "./art/desk";
import { anchor, chain, crag, rope } from "./art/harbour";
import { lantern } from "./art/lantern";
import { rail, slab, timbers, wall } from "./art/masonry";
import {
  CUT,
  FOAM,
  HAIR,
  MID,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  place,
  quad,
  rnd,
  seed,
  shape,
  span,
  tube,
} from "./art/pen";
import { sea, ship } from "./art/sea";
import { housing, stairs } from "./art/stairs";
import { stove } from "./art/stove";
import { flock, sloop, steamer } from "./art/vessels";
import { fish, gull } from "./art/wildlife";
import {
  type Point,
  $,
  all,
  clamp,
  find,
  fix,
  floor,
  item,
  max,
  min,
  mix,
  rect,
  round,
  sin,
  svg,
} from "./geometry";

type Tower = NonNullable<ReturnType<typeof measureTower>>;

type Area = [left: number, top: number, right: number, bottom: number];

type CableHome = {
  socket: Point;
  from: Point;
  edge: number;
  desk: number;
  floor: number;
  left: number;
  right: number;
  batter: number;
};

const scenery: {
  horizon: number;
  light: { x: number; y: number; s: number };
  cable: CableHome | undefined;
} = { horizon: 0, light: { x: 0, y: 0, s: 1 }, cable: undefined };

const SEA_GRADIENT = [
  [0, ".9 .05 252"],
  [0.1, ".78 .1 254"],
  [0.3, ".53 .17 259"],
  [1, ".37 .13 261"],
]
  .map(([at, c]) => `<stop offset="${at}" stop-color="oklch(${c})"/>`)
  .join("");

const hits =
  (u: number, v: number, w: number) =>
  ([a, b, c, d]: Area) =>
    u + w > a && u < c && v > b && v < d;

const spotIn = (id: string, origin: number) => {
  const r = rect($(id));
  return {
    x: r.left,
    y: r.top - origin,
    w: r.width,
    h: r.height,
    b: r.bottom - origin,
    r: r.right,
  };
};

function measureTower() {
  const page = $("page"),
    W = page.clientWidth,
    H = page.offsetHeight,
    origin = rect(page).top,
    spot = (id: string) => spotIn(id, origin),
    floorOf = (id: string) => round(spot(id).b);
  if (!W || !H) return null;
  const roof = floorOf("top"),
    f0 = floorOf("library"),
    fc = floorOf("capture"),
    f1 = floorOf("read"),
    f2 = floorOf("ask"),
    f3 = floorOf("agents"),
    base = floorOf("local");
  const wide = W >= 1200,
    roomy = W >= 700,
    tower = spot("read"),
    half = tower.w / 2,
    x = W / 2,
    library = find("#library .in"),
    tier = library && W >= 1200 ? rect(library).width / 2 + 62 : half;
  const thick = (y: number) => (roomy ? 34 + (12 * max(0, y - f0)) / (base - f0) : 13),
    lean = (y: number) => half + (wide ? 26 * max(0, (y - f0) / (base - f0)) ** 2 : 0);
  const left = (y: number) => x - lean(y),
    right = (y: number) => x + lean(y),
    inL = (y: number) => left(y) + thick(y),
    inR = (y: number) => right(y) - thick(y);
  const s = wide ? clamp((roof - 250) / 500, 1, 1.55) : roomy ? 0.92 : W < 360 ? 0.5 : 0.56,
    lx = wide ? x : roomy ? W * 0.3 : W * 0.25;
  scenery.horizon = round(roof - 118 * s);
  scenery.light = { x: lx, y: roof - 175 * s, s };
  const boatBox = spot("boat"),
    bs = boatBox.w / 560,
    water = round(boatBox.y + WATERLINE * bs),
    cave = wide ? min(500, half - 60) : min(560, W / 2 - 10);
  const vs = wide ? clamp(W / 1440, 1, 1.35) : roomy ? 0.85 : 0.62;
  const around = (query: string) =>
    all(query)
      .map(rect)
      .map((r): Area => [r.left - 24, r.top - origin - 14, r.right + 24, r.bottom - origin + 14]);
  return {
    W,
    H,
    spot,
    roof,
    f0,
    fc,
    f1,
    f2,
    f3,
    base,
    wide,
    roomy,
    half,
    x,
    tier,
    thick,
    lean,
    left,
    right,
    inL,
    inR,
    s,
    lx,
    boatBox,
    bs,
    water,
    cave,
    vs,
    around,
  };
}

function drawCoast(tower: Tower) {
  const { W, roof, f0, wide, roomy, left, right, water, vs, around } = tower,
    { horizon } = scenery;
  seed(31);
  const words = around("#library .side");
  const behind = (u: number, v: number, w: number) =>
    (u + w > left(v) && u < right(v) && v > f0) || (wide && words.some(hits(u, v, w)));
  let o =
    ink(`M0 ${horizon}H${W}`, HAIR) +
    sea(horizon, roof + 120, 0, W, "var(--line)", (t) => 0.5 * (1 - t) ** 1.6 + 0.1 * t, behind) +
    sea(roof + 120, water, 0, W, "var(--line)", (t) => 0.1 + 0.25 * t ** 6, behind, 15);
  const inland = min(W * (roomy ? 0.235 : 0.34), 480),
    high = wide ? 51 : roomy ? 34 : 20;
  if (roomy) o += hills(0, horizon, inland, high, 1);
  o += hills(W, horizon, inland, high, -1);
  if (roomy) o += village(W * (wide ? 0.105 : 0.12), horizon + 1, vs, -1, false);
  o += village(W - (wide ? 172 : roomy ? 132 : 122) * vs, horizon + 1, vs, 1);
  return o;
}

function drawSeabed(tower: Tower) {
  const { W, H, base, wide, x, lean, water, cave, around } = tower;
  seed(17);
  const wet = around("footer .sign > *, footer nav > div");
  let o =
    `<rect y="${water}" width="${W}" height="${H - water}" fill="url(#sea)" stroke="none"/>` +
    crag(x, base + 23, water, H, wide ? lean(base) + 20 : W / 2 + 60, cave) +
    `<rect y="${water}" width="${W}" height="${H - water}" fill="url(#sea)" stroke="none" opacity=".82"/>`;
  o +=
    ink(`M0 ${water}H${W}`) +
    sea(
      water + 6,
      H - 130,
      0,
      W,
      "#fff",
      (t) => 0.62 - t * 0.45,
      (u, v, w) => wet.some(hits(u, v, w)),
    );
  seed(9);
  const bed = span(40, (t): Point => [
    t * W,
    H - 74 - 26 * sin(t * 5 + 0.6) - 10 * sin(t * 17) - rnd() * 7,
  ]);
  o +=
    shape([...bed, [W, H + 4], [0, H + 4]], 0, "oklch(.33 .12 262)") +
    ink(line(bed), 1.2, "none", `${FOAM} opacity=".5"`);
  let sand = "";
  for (let i = 0; i < W / 7; i++) {
    const u = rnd() * W,
      k = floor((u / W) * 40),
      top = mix(item(bed, k)[1], item(bed, min(40, k + 1))[1], (u / W) * 40 - k),
      v = top + 5 + rnd() * rnd() * 80;
    sand += rnd() < 0.5 ? `M${fix(u)} ${fix(v)}h${fix(8 + rnd() * 34)}` : `M${fix(u)} ${fix(v)}h.1`;
  }
  o += ink(sand, 0.9, "none", `${FOAM} opacity=".5"`);
  for (const [u, n] of [
    [0.035, 5],
    [0.07, 3],
    [0.955, 4],
  ] as const)
    for (let i = 0; i < n; i++) {
      const a = u * W + i * 11,
        b = H - 76 - 26 * sin(u * 5 + 0.6),
        l = 46 + rnd() * 60,
        w = rnd() * 8 + 4;
      o += ink(
        line(
          bend(
            [
              [a, b + 6],
              [a + w, b - l * 0.3],
              [a - w, b - l * 0.65],
              [a + w * 0.6, b - l],
            ],
            5,
          ),
        ),
        1.5,
        "none",
        `${FOAM} opacity=".5"`,
      );
    }
  return o;
}

function drawMooring(tower: Tower) {
  const { spot, roomy, x, boatBox, bs, water, cave } = tower;
  let o = "";
  const an = spot("anchor");
  if (an.w) {
    const bow: Point = [boatBox.x + (BOW.x + 2) * bs, water - 2],
      ax = an.x + an.w / 2,
      ay = an.y + 8;
    const fall: Point[] = roomy
      ? [
          bow,
          [bow[0] + 5, water + 40],
          [mix(bow[0], ax, 0.16), water + 110],
          [mix(bow[0], ax, 0.58), mix(water, ay, 0.4)],
          [ax + 30, mix(water, ay, 0.74)],
          [ax + 22, ay - 26],
          [ax + 2, ay - 12],
        ]
      : [
          bow,
          [bow[0] + 3, water + 40],
          [bow[0] + 8, water + 90],
          [ax + 26, mix(water, ay, 0.62)],
          [ax + 20, ay - 30],
          [ax + 2, ay - 12],
        ];
    o += `<g stroke="#fff">${chain(bend(fall, 12))}${anchor(ax, ay, 0.34, "oklch(.4 .14 261)")}</g>`;
  }
  seed(2);
  if (roomy) {
    const a: Point = [boatBox.x + (STERN.x - 24) * bs, boatBox.y + STERN.y * bs],
      b: Point = [x - cave - 2, water - 92];
    o +=
      rope(bend([a, [mix(a[0], b[0], 0.4), max(a[1], b[1]) + 34], b], 14)) +
      ink(line(oval(b[0] - 1, b[1] - 2, 6, 8)), 2);
  }
  return o;
}

function drawShell(tower: Tower) {
  const { spot, roof, f0, fc, f1, f2, f3, base, wide, x, tier, thick, left, right, inL, inR } =
    tower;
  let o = "",
    kettle: Point | undefined;
  o += box(x - tier, roof, tier * 2, f0 - roof, 0);
  if (wide)
    for (const d of [-1, 1]) {
      seed(40 + d);
      o += wall(
        d,
        roof + 10,
        f0,
        () => x + d * tier,
        () => 28,
      );
    }
  o += shape(
    [
      ...span(12, (t): Point => [left(mix(f0, base, t)) + 4, mix(f0, base, t)]),
      ...span(12, (t): Point => [right(mix(base, f0, t)) - 4, mix(base, f0, t)]),
    ],
    0,
  );
  const st = spot("stair"),
    sx = st.x + st.w / 2,
    r = min(66, st.w / 2 - 6);
  seed(50);
  o += timbers(fc, inL(fc), inR(fc));
  seed(51);
  o += timbers(f1, inL(f1), inR(f1));
  seed(52);
  o += st.w
    ? timbers(f2, inL(f2), sx - r - 12) + timbers(f2, sx + r + 12, inR(f2))
    : timbers(f2, inL(f2), inR(f2));
  seed(53);
  o += timbers(f3, inL(f3), inR(f3));
  seed(54);
  if (st.w)
    o +=
      stairs(sx, f3, f2, r) +
      rail(f2, sx - r - 12, sx - r - 11) +
      housing(sx - r - 12, sx + r + 12, f2);
  const z = spot("stove");
  if (z.w) {
    seed(61);
    const zx = z.x + z.w / 2,
      py = f2 - 322,
      wx = inL(py),
      pipe = (k: number) =>
        `M${wx - 4} ${py + k}H${zx - 46}Q${zx + k} ${py + k} ${zx + k} ${py + 46}V${f2 - 200}`;
    o +=
      tube(pipe(0), 29) +
      ink([4, 7, 9.5, 11.5, 13].map(pipe).join(""), 0.5) +
      box(wx, py - 21, 7, 42, MID, WASH) +
      box(zx - 18, f2 - 262, 36, 7) +
      box(zx - 54, py - 18, 7, 36) +
      stove(zx, f2);
    kettle = [zx - 22, f2 - 181];
  }
  seed(71);
  o += wall(-1, (wide ? f0 : roof) + 8, base, left, thick);
  seed(72);
  o += wall(1, (wide ? f0 : roof) + 8, base, right, thick);
  return { art: o, kettle };
}

function drawWorkshop(tower: Tower) {
  const { W, spot, base, roomy, right, inL, inR } = tower;
  let o = "";
  const lap = spot("lap"),
    de = spot("desk"),
    so = spot("socket");
  seed(81);
  if (roomy) o += desk(de.x, de.y + 34, de.w, base - de.y - 34);
  else
    for (const [u, d] of [
      [de.x + 46, 1],
      [de.r - 46, -1],
    ] as const)
      o += shape(
        place(
          bend(
            [
              [-5, 10],
              [-5, 44],
              [-2, 48],
              [2, 44],
              [6, 28],
              [30, 20],
              [36, 10],
            ],
            4,
          ),
          u,
          de.y + 44,
          1,
          d,
        ),
        MID,
        WASH,
      );
  if (!roomy)
    o +=
      box(de.x - 6, de.y + 45, de.w + 12, 9, CUT) +
      ink(hatch(quad(de.x, de.y + 55, de.w, 6), 60, 3.4, 0.4), HAIR);
  seed(82);
  o += laptop(lap.x + lap.w / 2, lap.b, lap.w / 2, roomy ? 34 : 6);
  const boxY = round(so.y + so.h / 2),
    wallX = inR(boxY),
    out = right(boxY);
  seed(83);
  o += `<g transform="translate(${fix(wallX)} ${boxY})">${socket(0, 0)}</g>`;
  if (W - out > 30)
    o += `<g id="wire">${ink(`M${out} ${boxY}Q${(W + out) / 2} ${boxY + 30} ${W} ${boxY - 10}`, 1.8)}${box(out - 2, boxY - 9, 16, 18)}${ink(`M${out + 3} ${boxY - 9}v18M${out + 8} ${boxY - 9}v18`, HAIR)}<circle r="3.6" fill="var(--primary)" stroke="none"><animateMotion dur="2.2s" repeatCount="indefinite" path="M${W} ${boxY - 10}Q${(W + out) / 2} ${boxY + 30} ${out + 14} ${boxY}"/></circle></g>`;
  const cable: CableHome = {
    socket: [wallX - 27, boxY],
    from: roomy ? [min(lap.r + 22, de.r + 2), lap.b + 26] : [lap.x + 4, lap.b + 26],
    edge: roomy ? de.r + 8 : de.x - 7,
    desk: de.y + 52,
    floor: base - 4,
    left: inL(base) + 5,
    right: wallX,
    batter: (wallX - inR(boxY - 300)) / 300,
  };
  return { art: o, cable };
}

const steel = (q: readonly Point[]) => shape(q, CUT, SHADE) + ink(hatch(q, -45, 3.8, 0.12), HAIR);

function drawDecks(tower: Tower) {
  const { roof, f0, base, wide, roomy, half, x, tier, lean, left, inL, inR } = tower;
  let o = "";
  seed(91);
  o +=
    steel(quad(left(base) - 12, base, lean(base) * 2 + 24, 13)) +
    steel(quad(left(base) - 24, base + 13, lean(base) * 2 + 48, 15));
  seed(92);
  o += wide
    ? slab(x, f0, half + 12, half) +
      rail(f0, x - half, x - tier - 16) +
      rail(f0, x + tier + 16, x + half) +
      slab(x, roof, tier + 14, tier)
    : timbers(f0, inL(f0), inR(f0)) + slab(x, roof, half + (roomy ? 10 : 4), half);
  return o;
}

const thing = (cls: string, a: number, b: number, w: number, h: number, inner: string) =>
  `<div class="${cls}" style="left:${fix(a)}px;top:${fix(b)}px;width:${w}px;height:${h}px">${svg(w, h, inner)}</div>`;

const steam = ([a, b]: Point) =>
  `<div class="steam" style="left:${fix(a - 70)}px;top:${fix(b - 130)}px;width:60px;height:96px">${[
    0, 1,
  ]
    .map(
      (i) =>
        `<div class="wisp" style="animation-delay:${-i * 1.7}s">${svg(
          60,
          96,
          ink(
            line(
              bend(
                [
                  [34 - i * 8, 92],
                  [26 + i * 4, 74],
                  [36 - i * 6, 56],
                  [24 + i * 6, 36],
                  [32, 16],
                ],
                6,
              ),
            ),
            1.2,
          ),
        )}</div>`,
    )
    .join("")}</div>`;

function drawLife(tower: Tower, lens: string, kettle: Point | undefined) {
  const { W, roof, f0, fc, f1, f2, wide, roomy, left, right, s, lx, water, vs } = tower,
    { horizon, light } = scenery;
  const gap = W - right(f1);
  const [ga, gb, gw, gh] = [lx - 108 * s, roof - 264 * s, 216 * s, 182 * s];
  let l = `<div id="lens" style="left:${fix(ga)}px;top:${fix(gb)}px;width:${fix(gw)}px;height:${fix(gh)}px">${svg(gw, gh, `<g transform="translate(${fix(-ga)} ${fix(-gb)})">${lens}</g>`)}</div>`;
  seed(5);
  const at2 = (u: number, k: number, f: (x: number, y: number, s: number) => string, cls: string) =>
    thing(cls, W * u - 70, horizon - 69, 140, 80, f(70, 70, k));
  const bay = min(0.815, 1 - (208 * vs + 66) / W);
  if (wide)
    l +=
      at2(0.285, 0.8, ship, "sail") +
      at2(0.365, 0.36, sloop, "sail b") +
      at2(0.17, 0.42, sloop, "sail b") +
      at2(bay - 0.15, 0.3, sloop, "sail") +
      at2(bay - 0.08, 0.5, steamer, "sail b") +
      at2(bay, 0.74, ship, "sail") +
      thing(
        "fly",
        W * 0.395,
        horizon * 0.4,
        90,
        70,
        flock([
          [30, 34, 0.9],
          [62, 18, 0.65],
          [66, 48, 0.5],
        ]),
      ) +
      thing(
        "fly",
        light.x + 170 * s,
        horizon - 92,
        90,
        50,
        flock([
          [20, 28, 0.6],
          [46, 14, 0.5],
          [66, 30, 0.42],
        ]),
      );
  else
    l +=
      at2(roomy ? 0.56 : 0.55, roomy ? 0.62 : 0.42, ship, "sail b") +
      at2(roomy ? 0.74 : 0.71, roomy ? 0.4 : 0.3, sloop, "sail") +
      (roomy
        ? thing(
            "fly",
            W * 0.42,
            horizon - 130,
            90,
            60,
            flock([
              [30, 30, 0.7],
              [56, 18, 0.5],
            ]),
          )
        : "");
  if (gap > 120) {
    const c = left(f1) / 2 - 8,
      e = W - c,
      fit = min(1.6, (gap - 70) / 72);
    l +=
      thing("fly", c - 62, f0 + 150, 120, 60, gull(34, 34, 0.85, 0.12) + gull(84, 14, 0.6, -0.16)) +
      thing("rock", e - 40, f0 + 420, 90, 90, buoy(44, 66, 1.2)) +
      thing("rock", c - 40, fc + 250, 90, 90, buoy(44, 66, 1.1)) +
      thing("sail b", e - 66, fc + 560, 140, 110, ship(60, 96, fit)) +
      thing("fly", e - 50, fc + 120, 120, 60, gull(38, 30, 0.95, -0.18) + gull(88, 12, 0.6, 0.12));
    l +=
      thing("sail", c - 70, f1 + 620, 140, 110, ship(60, 96, fit)) +
      thing("rock", e - 40, f2 + 150, 90, 90, buoy(44, 66, 1.25)) +
      thing("fly", c - 50, f2 + 60, 120, 60, gull(34, 34, 0.8, 0.1) + gull(86, 14, 0.6, -0.2));
  }
  const shoal = (a: number, b: number, n: number, d: number) => {
    let q = "";
    for (let i = 0; i < n; i++) q += fish(24 + rnd() * 120, 14 + rnd() * 50, 0.8 + rnd() * 0.5, d);
    return thing("swim" + (d < 0 ? " b" : ""), a, b, 170, 80, q);
  };
  l +=
    shoal(W * (roomy ? 0.1 : 0.16), water + (roomy ? 110 : 26), roomy ? 7 : 4, 1) +
    (roomy ? shoal(W * 0.78, water + 70, 4, -1) : "");
  if (kettle) l += steam(kettle);
  return l;
}

function draw() {
  const tower = measureTower();
  if (!tower) return;
  const coast = drawCoast(tower),
    seabed = drawSeabed(tower),
    mooring = drawMooring(tower),
    shell = drawShell(tower),
    workshop = drawWorkshop(tower),
    decks = drawDecks(tower);
  seed(93);
  const light = lantern(tower.lx, tower.roof, tower.s, scenery.horizon);
  scenery.cable = workshop.cable;
  const art = $("art", SVGSVGElement);
  art.setAttribute("viewBox", `0 0 ${tower.W} ${tower.H}`);
  art.innerHTML = `<defs><linearGradient id="sea" x2="0" y2="1">${SEA_GRADIENT}</linearGradient></defs>${coast + seabed + mooring + shell.art + workshop.art + decks + light.art}`;
  $("life").innerHTML = drawLife(tower, light.lens, shell.kettle);
}

export { draw, scenery };
