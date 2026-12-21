import { clock } from "../demo/data";
import { openPassage } from "../demo/navigation";
import { fill } from "../i18n/fill";
import { turnLens } from "./art/lantern";
import { scenery } from "./backdrop";
import { wake } from "./frame";
import {
  type Point,
  $,
  PI,
  abs,
  all,
  atan2,
  clamp,
  context2d,
  cos,
  exp,
  floor,
  graphemes,
  hypot,
  item,
  last,
  max,
  min,
  mix,
  one,
  rand,
  rect,
  round,
  sin,
  sqrt,
  still,
} from "./geometry";
import { SMALL, VOICES, type Voice, isWave } from "./voices";

type Letter = { ch: string; x: number; mid: number; loud: number | undefined };

type Script = { y: number; mid: number; letters: Letter[]; peaks: Point[] };

type Spoken = {
  v: Voice;
  i: number;
  x: number;
  y: number;
  w: number;
  h: number;
  size: number;
  lines: string[];
  head: number;
  air: number;
  angle: number;
  script?: Script[];
  wide?: number;
  quiet?: boolean | null;
};

type Written = Spoken & { script: Script[]; wide: number };

type Field = [x: number, y: number, w: number, h: number];

const SPREAD = 0.2,
  LOW = -1.5,
  HIGH = -0.3,
  KNEE = 0.22;

const LOUD: Record<string, number> = {
  a: 1,
  e: 0.86,
  i: 0.74,
  o: 1,
  u: 0.8,
  y: 0.7,
  w: 0.62,
  l: 0.56,
  r: 0.52,
  m: 0.5,
  n: 0.46,
  g: 0.42,
  d: 0.4,
  b: 0.4,
  v: 0.4,
  j: 0.4,
  s: 0.34,
  z: 0.34,
  h: 0.3,
  f: 0.28,
  c: 0.26,
  k: 0.2,
  t: 0.18,
  p: 0.18,
  q: 0.2,
  x: 0.3,
};

const stage: {
  deepest: number;
  highest: number;
  FW: number;
  FH: number;
  dpr: number;
  angle: number;
  aim: number;
  way: number;
  rest: number;
  found: number[];
  at: number;
  spoken: Spoken[];
  layer: Point;
  field: Field;
  searching: boolean;
  astray: number;
  sway: number;
  heroLeft: number;
  heroTop: number;
  dirty: Field | null;
  maskRadius: number;
  maskHalfH: number;
} = {
  deepest: HIGH,
  highest: LOW,
  FW: 0,
  FH: 0,
  dpr: 1,
  angle: -1,
  aim: -1,
  way: -1,
  rest: 4,
  found: [0],
  at: 0,
  spoken: [],
  layer: [0, 0],
  field: [0, 0, 0, 0],
  searching: false,
  astray: 0,
  sway: 0,
  heroLeft: 0,
  heroTop: 0,
  dirty: null,
  maskRadius: 0,
  maskHalfH: 0,
};

const under = context2d($("fogc", HTMLCanvasElement)),
  beam = context2d($("beamc", HTMLCanvasElement)),
  voice = context2d($("voicec", HTMLCanvasElement)),
  lit = document.createElement("canvas"),
  over = context2d(lit),
  wedgeCanvas = document.createElement("canvas"),
  wedge = context2d(wedgeCanvas),
  dark = context2d(document.createElement("canvas")),
  bright = context2d(document.createElement("canvas")),
  noHover = matchMedia("(hover:none)");

const MASK_SCALE = 0.5;

let lastScroll = scrollY,
  finger: { id: number; x: number; on: boolean } | null = null,
  restTimer: ReturnType<typeof setTimeout> | undefined,
  lastVoiceFont = "",
  lastCursor = "";

function cancelRest() {
  if (restTimer !== undefined) {
    clearTimeout(restTimer);
    restTimer = undefined;
  }
}

const hasFog = () => stage.FW > 0;

const hit = () => stage.found[stage.at];

const isWritten = (p: Spoken): p is Written => p.script !== undefined && p.wide !== undefined;

const face = (c: CanvasRenderingContext2D, size: number, near: number) => {
  c.font = `${near > 1 ? 500 : 400} ${size}px "Inter Variable",sans-serif`;
  c.letterSpacing = `${near > 1 ? -0.014 * size : 0}px`;
};

const snap = (v: number) => floor(v * stage.dpr) / stage.dpr;

const textWidth = (text: string) => under.measureText(text).width;

const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

const inkOf = (p: Spoken) => (p.v.near ? "oklch(.22 .02 260)" : "oklch(.36 .05 258)");

const kind = (l: number) => (l <= 0.02 ? 0 : l >= 0.86 ? 2 : 1);

const within = (e: Event, query: string) =>
  e.target instanceof Element && e.target.closest(query) !== null;

function write(p: Spoken) {
  const { size } = p,
    { light } = scenery;
  face(under, size, p.v.near);
  p.wide =
    max(
      ...[p.x, p.x + p.w].flatMap((x) =>
        [p.y, p.y + p.h].map((y) => abs(atan2(y - light.y, x - light.x) - p.angle)),
      ),
    ) /
      SPREAD +
    0.02;
  p.script = p.lines.map((text, n): Script => {
    const y = p.y + size * (1 + n * 1.28),
      mid = y - size * 0.34,
      letters = graphemes(text).map((ch, i, chars): Letter => {
        const before = chars.slice(0, i).join(""),
          x = textWidth(before);
        return {
          ch,
          x: p.x + x,
          mid: p.x + (x + textWidth(before + ch)) / 2,
          loud: LOUD[ch.toLowerCase().normalize("NFD").charAt(0).replace("ł", "l")],
        };
      });
    const words: Letter[][] = [[]];
    for (const l of letters)
      if (l.loud) last(words).push(l);
      else if (l.ch === " ") words.push([]);
    const end = (word: Letter[]) => 2 * last(word).mid - last(word).x;
    const level = (x: number) => {
      const w = words.find((q) => q.length && x > item(q, 0).x - 1 && x < end(q) + 1);
      if (!w) return 0;
      let sum = 0,
        weights = 0;
      for (const l of w) {
        const k = exp(-(((x - l.mid) / (size * 0.3)) ** 2));
        sum += k * (l.loud ?? 0);
        weights += k;
      }
      return (
        (sum / (weights || 1)) *
        ease(-0.35, 1, (x - item(w, 0).x) / (size * 0.5)) *
        ease(-0.25, 1, (end(w) - x) / (size * 0.75))
      );
    };
    const peaks: Point[] = [[p.x, 0]],
      stop = p.x + textWidth(text),
      swing = max(3.3, size * 0.32) / 2,
      chance = rand(p.i * 97 + n + 3);
    for (let x = p.x, up = 1; x < stop; up = -up) {
      x += swing * (0.86 + chance() * 0.28);
      peaks.push([x, up * size * 0.6 * level(x) * (0.82 + chance() * 0.28)]);
    }
    return { y, mid, letters, peaks };
  });
}

function litAt(x: number, y: number) {
  const { light } = scenery,
    off = abs(atan2(y - light.y, x - light.x) - stage.angle) / SPREAD;
  return off > 1 ? 0 : off > 0.8 ? (1 - off) * 3.5 : off > 0.6 ? 1 - (off - 0.6) * 1.5 : 1;
}

function penLine(
  c: CanvasRenderingContext2D,
  p: Spoken,
  { mid, peaks }: Script,
  glow: (x: number, y: number) => number,
  from = 0,
  to = 1e5,
) {
  const { size, v } = p,
    near = peaks.filter(([x]) => x > from - size && x < to + size),
    samples = near.map(([x, a]): [x: number, a: number, light: number] => {
      const l = glow(x, mid);
      return [x, a * (1 - ease(0.04, 0.36, l)), l];
    });
  c.lineCap = c.lineJoin = "round";
  c.strokeStyle = "oklch(.42 .06 258)";
  c.globalAlpha = v.near ? 0.27 : 0.24;
  if (samples.some((q) => q[2] <= 0.4))
    for (const [width, loud] of [
      [max(0.8, size * 0.068), 0],
      [max(1.1, size * 0.1), size * 0.2],
    ] as const) {
      c.lineWidth = width;
      c.beginPath();
      for (let i = 1; i < samples.length; i++) {
        const [x1, a1, l1] = item(samples, i - 1),
          [x2, a2, l2] = item(samples, i),
          m = (x1 + x2) / 2;
        if (max(l1, l2) > 0.4 || max(abs(a1), abs(a2)) < loud) continue;
        c.moveTo(x1, mid + a1);
        c.bezierCurveTo(m, mid + a1, m, mid + a2, x2, mid + a2);
      }
      c.stroke();
    }
  c.globalAlpha = 1;
}

function shiftToLayer(c: CanvasRenderingContext2D) {
  c.setTransform(
    stage.dpr,
    0,
    0,
    stage.dpr,
    -1 * stage.layer[0] * stage.dpr,
    -1 * stage.layer[1] * stage.dpr,
  );
}

function speak(p: Written) {
  const off = abs(p.angle - stage.angle) / SPREAD,
    c = voice,
    dim = off - p.wide > 1,
    clear = off + p.wide < 0.6;
  if ((dim || clear) && p.quiet === dim) return;
  p.quiet = dim || clear ? dim : null;
  c.clearRect(p.x - 6, p.y - 1, p.w + 14, p.h + 2);
  const { size } = p,
    high = size * 1.28,
    copy = (from: CanvasRenderingContext2D, a: number, b: number, top: number) => {
      const x = round((a - stage.layer[0]) * stage.dpr),
        y = round((top - stage.layer[1]) * stage.dpr),
        w = round((b - a) * stage.dpr),
        h = round(high * stage.dpr);
      if (w > 0) {
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.drawImage(from.canvas, x, y, w, h, x, y, w, h);
        shiftToLayer(c);
      }
    };
  p.script.forEach((s, n) => {
    const { letters, mid, y } = s,
      top = p.y + n * high,
      glows = letters.map((l) => litAt(l.mid, mid)),
      edge = (i: number) =>
        i
          ? i < letters.length
            ? round((item(letters, i).x - stage.layer[0]) * stage.dpr) / stage.dpr + stage.layer[0]
            : p.x + p.w + 8
          : p.x - 6;
    for (let i = 0, j; i < letters.length; i = j) {
      const k = kind(item(glows, i));
      for (j = i + 1; j < letters.length && kind(item(glows, j)) === k;) j++;
      const a = edge(i),
        b = edge(j);
      if (k !== 1) {
        copy(k ? bright : dark, a, b, top);
        continue;
      }
      let minGlow = 1;
      for (let m = i; m < j; m++) {
        const g = item(glows, m);
        if (g < minGlow) minGlow = g;
      }
      if (minGlow < 0.5) {
        c.save();
        c.beginPath();
        c.rect(a, top, b - a, high);
        c.clip();
        penLine(c, p, s, litAt, a, b);
        c.restore();
      }
      const fontKey = `${size}:${p.v.near > 1 ? 1 : 0}`;
      if (lastVoiceFont !== fontKey) {
        face(c, size, p.v.near);
        lastVoiceFont = fontKey;
      }
      c.fillStyle = inkOf(p);
      for (let m = i; m < j; m++) {
        const q = ease(0.54, 0.86, item(glows, m));
        if (q > 0) {
          const letter = item(letters, m);
          c.globalAlpha = q;
          c.fillText(letter.ch, letter.x, y);
        }
      }
      c.globalAlpha = 1;
    }
  });
}

function layVoices() {
  const small = stage.spoken.filter((p): p is Written => isWritten(p) && p.i !== hit());
  voice.canvas.hidden = !small.length;
  if (!small.length) return;
  stage.layer = [snap(min(...small.map((p) => p.x)) - 8), snap(min(...small.map((p) => p.y)) - 4)];
  const w = max(...small.map((p) => p.x + p.w)) + 12 - stage.layer[0],
    h = max(...small.map((p) => p.y + p.h)) + 4 - stage.layer[1];
  for (const c of [voice, dark, bright]) {
    [c.canvas.width, c.canvas.height] = [w * stage.dpr, h * stage.dpr];
    shiftToLayer(c);
  }
  lastVoiceFont = "";
  voice.canvas.style.cssText = `left:${stage.layer[0]}px;top:${stage.layer[1]}px;width:${voice.canvas.width / stage.dpr}px;height:${voice.canvas.height / stage.dpr}px`;
  for (const p of small) {
    face(bright, p.size, p.v.near);
    bright.fillStyle = inkOf(p);
    for (const s of p.script) {
      penLine(dark, p, s, () => 0);
      for (const l of s.letters) bright.fillText(l.ch, l.x, s.y);
    }
  }
}

function broken(v: Voice, size: number, room: number) {
  face(under, size, v.near);
  let lines = v.lines;
  if (lines.some((l) => textWidth(l) > room)) {
    lines = [""];
    for (const word of v.text.split(" ")) {
      const next = `${last(lines)} ${word}`.trim();
      if (textWidth(next) <= room) lines[lines.length - 1] = next;
      else lines.push(word);
    }
  }
  return { lines, w: max(...lines.map(textWidth)) };
}

function hang() {
  const { horizon, light } = scenery,
    big = stage.FW >= 1200,
    roomy = stage.FW >= 700,
    found = hit(),
    k = min(1.1, stage.FW / 1440),
    down = horizon / 722;
  const top = big ? 0 : rect(one(".say")).bottom - rect($("top")).top,
    deep = horizon - top,
    left = light.x + 92 * light.s;
  const spot = (v: Voice, i: number): [x: number, y: number, size: number] | undefined => {
    const mine = i === found;
    if (big) return [(stage.FW / 2) * (1 + v.fx), v.y * down, max(v.size * k, mine ? 24 : 0)];
    if (roomy)
      return [
        left + ((v.fx - 0.07) / 0.84) * (stage.FW - 30 - left),
        top + 20 + ((v.y - 80) / 570) * (deep - 60),
        mine ? 25 : max(10.5, v.size * 0.86),
      ];
    if (mine) return [22, top + 62, 21];
    const m = SMALL[i];
    return m && [22 + m[0] * (stage.FW - 40), top + 40 + m[1] * (deep - 70), m[2]];
  };
  stage.spoken = [];
  for (const i of found === undefined ? VOICES.keys() : [found, ...VOICES.keys()]) {
    const v = VOICES[i],
      s = v && !stage.spoken.some((p) => p.i === i) && spot(v, i);
    if (!v || !s) continue;
    const [sx, sy, size] = s,
      { lines, w } = broken(v, size, big ? 560 : stage.FW - 44),
      x = min(sx, stage.FW - 20 - w),
      y = sy - size,
      h = size * 1.28 * lines.length,
      head = i === found ? 20 + size * 0.2 : 0,
      air = i === found ? 10 : 3;
    if (
      !big &&
      (y + h > horizon - 8 ||
        (i !== found && y + h > light.y - 290 * light.s && x < light.x + 135 * light.s))
    )
      continue;
    if (
      stage.spoken.some(
        (p) =>
          x < p.x + p.w + 10 &&
          x + w + 10 > p.x &&
          y - head < p.y + p.h + max(air, p.air) &&
          y + h + max(air, p.air) > p.y - p.head,
      )
    )
      continue;
    stage.spoken.push({
      v,
      i,
      x,
      y,
      w,
      h,
      size,
      lines,
      head,
      air,
      angle: atan2(
        y + size * 0.7 + (lines.length - 1) * size * 0.64 - light.y,
        x + w / 2 - light.x,
      ),
    });
  }
  stage.deepest = max(HIGH, ...stage.spoken.map((p) => p.angle)) + 0.05;
  stage.highest = max(LOW, min(...stage.spoken.map((p) => p.angle)));
  stage.spoken.filter((p) => isWave(p.v)).forEach(write);
}

function bakeWedgeMask() {
  const { light } = scenery,
    [bx, by, bw, bh] = stage.field;
  const radius =
    max(
      hypot(bx - light.x, by - light.y),
      hypot(bx + bw - light.x, by - light.y),
      hypot(bx - light.x, by + bh - light.y),
      hypot(bx + bw - light.x, by + bh - light.y),
    ) + 16;
  const halfH = Math.ceil(radius * sin(SPREAD)) + 4;
  stage.maskRadius = radius;
  stage.maskHalfH = halfH;
  wedgeCanvas.width = max(1, Math.ceil(radius * MASK_SCALE));
  wedgeCanvas.height = max(1, Math.ceil(halfH * 2 * MASK_SCALE));
  wedge.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, halfH * MASK_SCALE);
  wedge.clearRect(0, -halfH, radius, halfH * 2);
  wedge.save();
  wedge.beginPath();
  wedge.moveTo(0, 0);
  wedge.arc(0, 0, radius, -SPREAD, SPREAD);
  wedge.closePath();
  wedge.clip();
  const mask = wedge.createConicGradient(-PI, 0, 0),
    w = SPREAD / (2 * PI);
  for (const [o, a] of [
    [-1, 0],
    [-0.8, 0.7],
    [-0.6, 1],
    [0.6, 1],
    [0.8, 0.7],
    [1, 0],
  ] as const)
    mask.addColorStop(0.5 + o * w, `rgb(0 0 0/${a})`);
  wedge.fillStyle = mask;
  wedge.fillRect(0, -halfH, radius, halfH * 2);
  wedge.restore();
}

function fog(jump: boolean) {
  const { horizon, light } = scenery,
    hero = $("top"),
    heroRect = rect(hero),
    big = innerWidth >= 1200;
  stage.heroLeft = heroRect.left;
  stage.heroTop = heroRect.top + scrollY;
  [stage.FW, stage.FH] = [hero.clientWidth, hero.clientHeight];
  stage.dpr = min(2, max(1, devicePixelRatio || 1), sqrt(8e6 / (stage.FW * stage.FH)));
  [under.canvas.width, under.canvas.height] = [stage.FW * stage.dpr, stage.FH * stage.dpr];
  under.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
  hang();
  layVoices();
  const from = big ? stage.FW * 0.4 : 0,
    high = big ? 66 : rect(one(".say")).bottom - heroRect.top + 8;
  const bx = snap(max(0, light.x - (light.y - high) * 0.14 - 12)),
    by = snap(high - 4),
    bw = snap(stage.FW - bx),
    bh = snap(horizon - by);
  stage.field = [bx, by, bw, bh];
  stage.dirty = null;
  for (const c of [beam, over]) {
    [c.canvas.width, c.canvas.height] = [round(bw * stage.dpr), round(bh * stage.dpr)];
    c.setTransform(stage.dpr, 0, 0, stage.dpr, -bx * stage.dpr, -by * stage.dpr);
  }
  beam.canvas.style.cssText = `left:${bx}px;top:${by}px;width:${bw}px;height:${bh}px`;
  beam.canvas.hidden = false;
  bakeWedgeMask();
  under.strokeStyle = "oklch(.6 .085 257)";
  const buckets = new Map<number, number[]>();
  for (let y = high; y < horizon - 3; y += 4)
    for (let x = from; x < stage.FW; x += 18) {
      const bank = 0.55 + 0.3 * sin(x * 0.0052 + y * 0.021) + 0.3 * sin(x * 0.0027 - y * 0.034 + 2),
        edge = big ? (x - from) / (stage.FW * 0.24) : (y - high) / 70,
        alpha = clamp(bank * 0.34 * min(1, edge) * min(1, (horizon - y) / 60 + 0.35), 0, 0.34),
        level = round(alpha * 50) / 50;
      if (level <= 0) continue;
      let list = buckets.get(level);
      if (!list) {
        list = [];
        buckets.set(level, list);
      }
      list.push(x, y + 0.5);
    }
  for (const [level, coords] of buckets) {
    under.globalAlpha = level;
    under.beginPath();
    for (let i = 0; i < coords.length; i += 2) {
      const x = item(coords, i),
        y = item(coords, i + 1);
      under.moveTo(x, y);
      under.lineTo(x + 18, y);
    }
    under.stroke();
  }
  over.fillStyle = "#fff";
  over.fillRect(0, 0, stage.FW, stage.FH);
  for (const p of stage.spoken) {
    const { v, i, x, y, size, lines } = p;
    if (i === hit() || isWave(v)) continue;
    under.fillStyle = "oklch(.42 .06 258)";
    under.globalAlpha = v.near === 2 ? 0.26 : 0.3;
    over.fillStyle = "oklch(.22 .02 260)";
    for (const c of [under, over]) {
      face(c, size, v.near);
      lines.forEach((l, n) => c.fillText(l, x, y + size + n * size * 1.28));
    }
  }
  under.globalAlpha = 1;
  const far = max(...stage.spoken.map((p) => hypot(p.x + p.w - light.x, p.y - light.y))) / 0.78,
    reach = over.createRadialGradient(light.x, light.y, 60, light.x, light.y, far);
  for (const [stop, alpha] of [
    [0, 1],
    [0.8, 0.97],
    [1, 0],
  ] as const)
    reach.addColorStop(stop, `rgb(0 0 0/${alpha})`);
  over.globalCompositeOperation = "destination-in";
  over.fillStyle = reach;
  over.fillRect(0, 0, stage.FW, stage.FH);
  over.globalCompositeOperation = "source-over";
  const marker = $("hit"),
    p = stage.found.length ? stage.spoken[0] : undefined;
  marker.hidden = !p;
  if (p) {
    const low = $("q", HTMLInputElement).value.trim().toLowerCase();
    marker.innerHTML =
      `<small>${clock(p.v.t)}</small>` +
      p.lines
        .map((l) => {
          const a = l.toLowerCase().indexOf(low),
            b = a + low.length;
          return a < 0 ? l : `${l.slice(0, a)}<mark>${l.slice(a, b)}</mark>${l.slice(b)}`;
        })
        .join("<br>");
    marker.style.cssText = `left:${p.x}px;top:${p.y - p.size * 0.2 - 20}px;font-size:${p.size}px`;
    if (stage.rest > 0) stage.aim = p.angle;
    if (jump) stage.angle = stage.aim;
  }
  shine();
}

function beamBounds(): Field {
  const { light } = scenery,
    [bx, by, bw, bh] = stage.field,
    r = stage.maskRadius,
    a0 = stage.angle - SPREAD,
    a1 = stage.angle + SPREAD;
  let minX = light.x,
    maxX = light.x,
    minY = light.y,
    maxY = light.y;
  for (const a of [a0, a1]) {
    const px = light.x + cos(a) * r,
      py = light.y + sin(a) * r;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  if (a0 <= -PI / 2 && a1 >= -PI / 2) minY = min(minY, light.y - r);
  if (a0 <= 0 && a1 >= 0) maxX = max(maxX, light.x + r);
  const x0 = max(bx, floor(minX) - 4),
    y0 = max(by, floor(minY) - 4),
    x1 = min(bx + bw, Math.ceil(maxX) + 4),
    y1 = min(by + bh, Math.ceil(maxY) + 4);
  return [x0, y0, max(0, x1 - x0), max(0, y1 - y0)];
}

function shine() {
  const { light } = scenery,
    [bx, by] = stage.field,
    dpr = stage.dpr;
  if (stage.dirty) {
    const [px, py, pw, ph] = stage.dirty;
    beam.clearRect(px - 4, py - 4, pw + 8, ph + 8);
  } else beam.clearRect(...stage.field);
  const next = beamBounds();
  stage.dirty = next;
  const [dx, dy, dw, dh] = next;
  if (dw > 0 && dh > 0) {
    const sx = max(0, floor((dx - bx) * dpr)),
      sy = max(0, floor((dy - by) * dpr)),
      sw = min(lit.width - sx, Math.ceil(dw * dpr) + 1),
      sh = min(lit.height - sy, Math.ceil(dh * dpr) + 1);
    if (sw > 0 && sh > 0) {
      beam.save();
      beam.setTransform(dpr, 0, 0, dpr, -bx * dpr, -by * dpr);
      beam.beginPath();
      beam.rect(dx, dy, dw, dh);
      beam.clip();
      beam.translate(light.x, light.y);
      beam.rotate(stage.angle);
      beam.drawImage(wedgeCanvas, 0, -stage.maskHalfH, stage.maskRadius, stage.maskHalfH * 2);
      beam.globalCompositeOperation = "source-in";
      beam.setTransform(1, 0, 0, 1, 0, 0);
      beam.drawImage(lit, sx, sy, sw, sh, sx, sy, sw, sh);
      beam.restore();
    }
  }
  for (const p of stage.spoken) if (isWritten(p) && p.i !== hit()) speak(p);
  turnLens(stage.angle);
}

const byScroll = () => stage.FW < 700 || noHover.matches;

const course = () =>
  mix(
    stage.highest,
    stage.deepest - 0.06,
    clamp(scrollY / max(1, scenery.horizon - innerHeight * 0.34), 0, 1),
  );

function leaveFrom() {
  stage.astray = stage.aim - course();
  stage.sway = 0;
  stage.searching = false;
}

function turn(dt: number) {
  const held = stage.rest > 0;
  stage.rest -= dt;
  if (byScroll()) {
    if (stage.rest <= 0) {
      if (held) leaveFrom();
      stage.sway += dt;
      stage.aim = course() + stage.astray + 0.045 * sin(stage.sway * 0.7);
    }
  } else if (stage.rest < 0) {
    if (stage.aim < LOW) stage.way = 1;
    if (stage.aim > HIGH) stage.way = -1;
    stage.aim += stage.way * dt * 0.075;
  }
  const gap = stage.aim - stage.angle;
  if (abs(gap) > 0.0004) {
    stage.angle += gap * (1 - exp(-dt * (byScroll() && stage.rest <= 0 ? 9 : 4.5)));
    shine();
    return true;
  }
  if (stage.rest > 0) {
    cancelRest();
    restTimer = setTimeout(
      () => {
        restTimer = undefined;
        stage.rest = 0;
        wake();
      },
      Math.ceil(stage.rest * 1000),
    );
    return false;
  }
  return true;
}

const soft = (e: number, k: number) => k * (1 - exp(-e / k));

function bearing([x, y]: Point) {
  const { light } = scenery,
    dx = x - light.x,
    up = light.y - y,
    rise = (up + sqrt(up * up + 48400)) / 2,
    t = clamp((dx - 30) / (stage.FW < 700 ? 80 : 200), 0, 1),
    a = mix(atan2(-rise, dx), atan2(-up, max(dx, 1)), t * t * (3 - 2 * t)),
    end = stage.deepest - 0.06;
  return a < LOW + KNEE
    ? LOW + KNEE - soft(LOW + KNEE - a, KNEE)
    : a > end
      ? end + soft(a - end, 0.06)
      : a;
}

const heroAt = (e: MouseEvent): Point => [
  e.clientX - stage.heroLeft,
  e.clientY - (stage.heroTop - scrollY),
];

const inLight = ([x, y]: Point) =>
  stage.spoken.find(
    (p) =>
      x > p.x - 6 &&
      x < p.x + p.w + 6 &&
      y > p.y - 4 &&
      y < p.y + p.h + 4 &&
      abs(p.angle - stage.angle) < SPREAD,
  );

function steer(e: MouseEvent) {
  if (within(e, "#find,.acts")) return;
  const p = heroAt(e);
  stage.aim = bearing(p);
  stage.rest = 3;
  stage.searching = false;
  cancelRest();
  const nextCursor = !within(e, ".say") && inLight(p) ? "pointer" : "";
  if (nextCursor !== lastCursor) {
    $("top").style.cursor = nextCursor;
    lastCursor = nextCursor;
  }
  if (still.matches) {
    stage.angle = stage.aim;
    shine();
  } else wake();
}

function label(name: "empty" | "hits" | "none") {
  const text = $("find").dataset[name];
  if (text === undefined) throw new Error(`The search has no ${name} label`);
  return text;
}

function search(step = 0) {
  const q = $("q", HTMLInputElement).value.trim(),
    low = q.toLowerCase();
  stage.found = low ? VOICES.flatMap((v, i) => (v.text.toLowerCase().includes(low) ? i : [])) : [];
  stage.at = stage.found.length && step ? (stage.at + step) % stage.found.length : 0;
  stage.rest = stage.found.length ? 6 : 0;
  cancelRest();
  const found = hit(),
    v = found === undefined ? undefined : VOICES[found];
  fog(still.matches);
  wake();
  $("hits").textContent = !q
    ? label("empty")
    : v
      ? fill(label("hits"), {
          index: stage.at + 1,
          total: stage.found.length,
          speaker: v.who,
          time: clock(v.t),
        })
      : fill(label("none"), { query: q });
  $("jump").hidden = !v;
}

function settleLight() {
  stage.rest = 4;
  cancelRest();
  fog(true);
}

function ask(step?: number) {
  search(step);
  stage.searching = stage.found.length > 0;
}

function attachSearch() {
  const field = $("q", HTMLInputElement);
  field.addEventListener("input", () => ask());
  $("find").addEventListener("submit", (e) => {
    e.preventDefault();
    ask(1);
  });
  all(".tries button").forEach((b) =>
    b.addEventListener("click", () => {
      field.value = b.textContent ?? "";
      ask();
    }),
  );
  for (const link of [$("jump"), $("hit")])
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const found = hit(),
        result = found === undefined ? undefined : VOICES[found];
      if (result) openPassage(result.id, result.t);
    });
}

function attachHeroPointer() {
  const hero = $("top");
  hero.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") finger = { id: e.pointerId, x: e.clientX, on: false };
    else steer(e);
  });
  hero.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "touch") return steer(e);
    if (finger?.id !== e.pointerId) return;
    finger.on ||= abs(e.clientX - finger.x) > 8;
    if (finger.on) steer(e);
  });
  for (const end of ["pointerup", "pointercancel"] as const)
    hero.addEventListener(end, () => {
      finger = null;
    });
  hero.addEventListener("click", (e) => {
    if (within(e, ".say,#hit")) return;
    const p = inLight(heroAt(e));
    if (p) openPassage(p.v.id, p.v.t);
    else steer(e);
  });
}

function attachScrollSteering() {
  addEventListener(
    "scroll",
    () => {
      const step = abs(scrollY - lastScroll);
      lastScroll = scrollY;
      if (!stage.FW || !byScroll() || still.matches) return;
      if (stage.rest > 0 && !stage.searching) {
        stage.rest = 0;
        cancelRest();
        leaveFrom();
        wake();
      }
      if (stage.rest <= 0) stage.astray *= exp(-step / 170);
    },
    { passive: true },
  );
}

export { attachHeroPointer, attachScrollSteering, attachSearch, hasFog, search, settleLight, turn };
