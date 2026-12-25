import { type RecordingId, recordings } from "../demo/data";
import { lasts } from "../demo/reading";
import type { Language, Recording } from "../demo/recording";
import { HAIR, MID, WASH, box, hatch, ink, oval, quad, seed, shape } from "./art/pen";
import { wake } from "./frame";
import {
  $,
  abs,
  all,
  clamp,
  context2d,
  cos,
  exp,
  find,
  fix,
  floor,
  item,
  last,
  max,
  min,
  mix,
  one,
  rect,
  round,
  rubber,
  sin,
  still,
} from "./geometry";
import { drawStill } from "./rooms/still";
import { windTape } from "./rooms/tape";

type ReaderChange = {
  id: RecordingId;
  recording: Recording;
  time: number;
  playing: boolean;
  language: Language;
  names: Record<string, string>;
};

declare global {
  interface WindowEventMap {
    readerchange: CustomEvent<ReaderChange>;
    readertime: CustomEvent<number>;
    lampseek: CustomEvent<number>;
  }
}

type Beam = { top: number; bottom: number; right: number; warm: number; haze: number };

type Passage = {
  i: number;
  p: HTMLElement;
  top: number;
  bottom: number;
  right: number;
  lit?: string;
};

const BEAM_KEYS = ["top", "bottom", "right", "warm", "haze"] as const,
  GRAIN = 4;

const reader: {
  language: Language | undefined;
  names: Record<string, string> | undefined;
  recording: Recording;
  now: number;
  playing: boolean;
  boxes: Passage[];
  stray: Beam;
  room: { w: number; h: number; pad: number };
} = {
  language: undefined,
  names: undefined,
  recording: recordings.edda,
  now: 7,
  playing: false,
  boxes: [],
  stray: { top: 0, bottom: 0, right: 0, warm: 0, haze: 0 },
  room: { w: 0, h: 0, pad: 84 },
};

const lamp = { y: 0, v: 0, held: false, top: 0, bottom: 0, right: 0, warm: 1, haze: 12 };

let hold: { id: number; off: number; was: boolean } | null = null,
  glow: CanvasRenderingContext2D | undefined,
  grip: HTMLElement | undefined,
  headGroup: SVGGElement | undefined,
  neckGroup: SVGGElement | undefined,
  glowImage: ImageData | null = null,
  lampReady = false;

const isPlaying = () => reader.playing;

const isLampHeld = () => lamp.held;

const lines = () => reader.recording.lines;

const activeIndex = () => Number(find("#lines .now")?.dataset.i ?? item(reader.boxes, 0).i);

const findBox = (i: number) => reader.boxes.find((b) => b.i === i);

function boxAt(i: number) {
  const found = findBox(i);
  if (!found) throw new Error(`No measured passage ${i}`);
  return found;
}

const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

seed(14);

const HEAD =
  box(-31, -19, 14, 38, MID, WASH) +
  ink("M-31 -11h14M-31 11h14" + hatch(quad(-23, -18, 6, 36), 90, 1.8, 0.2), HAIR) +
  `<g id="neck">${box(-18, -4, 9, 8)}${shape([
    [-10, -8],
    [-3, -10],
    [0, -14],
    [16, -22],
    [18, -22],
    [18, 22],
    [16, 22],
    [0, 14],
    [-3, 10],
    [-10, 8],
  ])}${ink(
    hatch(
      [
        [-9, 1],
        [0, 2],
        [16, 4],
        [16, 21],
        [0, 13],
        [-9, 7],
      ],
      4,
      2.2,
      0.2,
    ) + "M-3 -10v20M0 -14v28",
    HAIR,
  )}${shape(oval(18, 0, 4, 22), MID, "var(--highlight-strong)")}</g>`;

function initLamp() {
  if (lampReady) return;
  glow = context2d($("glow", HTMLCanvasElement));
  grip = $("grip");
  $("lamp", SVGSVGElement).innerHTML = `<g id="pole"></g><g id="head">${HEAD}</g>`;
  headGroup = $("head", SVGGElement);
  neckGroup = $("neck", SVGGElement);
  lampReady = true;
  attachLampGrip();
  measure();
  drawPole();
  restLamp();
}

function inkLines() {
  for (const b of reader.boxes) {
    const share = (min(b.bottom, lamp.bottom) - max(b.top, lamp.top)) / (b.bottom - b.top),
      v = `${round(smooth(0.3, 0.95, share) * 100)}%`;
    if (b.lit !== v) b.p.style.setProperty("--lit", (b.lit = v));
  }
}

function drawLamp() {
  if (!lampReady || !glow || !grip || !headGroup || !neckGroup) return;
  inkLines();
  const x = 38,
    y = lamp.y,
    mid = (lamp.top + lamp.bottom) / 2,
    tilt = clamp((mid - y) / 110, -0.3, 0.3),
    mx = x + 18 * cos(tilt),
    my = y + 18 * sin(tilt);
  headGroup.setAttribute("transform", `translate(${x} ${fix(y)})`);
  neckGroup.setAttribute("transform", `rotate(${fix(tilt * 57)} -18 0)`);
  grip.style.transform = `translateY(${fix(y - 28)}px)`;
  const { w, h, pad } = reader.room;
  if (!w || !h) return;
  if (!glowImage || glowImage.width !== w || glowImage.height !== h)
    glowImage = glow.createImageData(w, h);
  const px = glowImage.data;
  px.fill(0);
  const half = (lamp.bottom - lamp.top) / 2,
    reach = pad - 6 - mx,
    end = min(lamp.right + 210, w * GRAIN),
    start = min(lamp.right + 8, end - 70);
  for (let i = floor(mx / GRAIN); i < w; i++) {
    const u = (i + 0.5) * GRAIN,
      s = smooth(0, reach, u - mx),
      open = smooth(-24, reach + 12, u - mx),
      c = mix(my, mid, open),
      tall = mix(15, half + 2, open),
      soft = mix(6, lamp.haze, open),
      power = mix(0.62, 0.34, s) * (1 - smooth(start, end, u)) * lamp.warm;
    if (u < mx - 3 || power <= 0) continue;
    for (let j = max(0, floor((c - tall - 44) / GRAIN)); j < min(h, (c + tall + 44) / GRAIN); j++) {
      const k = (j * w + i) * 4;
      px[k] = 146;
      px[k + 1] = 196;
      px[k + 2] = 255;
      px[k + 3] =
        255 * power * (1 - smooth(tall - soft * 0.7, tall + soft, abs((j + 0.5) * GRAIN - c)));
    }
  }
  glow.putImageData(glowImage, 0, 0);
}

function drawPole() {
  if (!lampReady || !glow) return;
  const wide = rect(glow.canvas),
    script = $("script");
  reader.room = {
    w: round(wide.width / GRAIN),
    h: round(wide.height / GRAIN),
    pad: parseFloat(getComputedStyle(script).paddingLeft),
  };
  [glow.canvas.width, glow.canvas.height] = [reader.room.w, reader.room.h];
  glowImage = null;
  const top = rect(script).top,
    x = 14,
    up = innerWidth < 700 ? 8 : rect(one(".tools")).bottom - top + 22,
    down = innerWidth < 700 ? script.clientHeight : rect($("read")).bottom - top;
  $("pole", SVGGElement).innerHTML =
    box(x - 2.6, up, 5.2, down - up) +
    ink(`M${x + 1} ${up + 2}V${down - 2}`, HAIR) +
    shape(oval(x, up - 5, 6, 6), MID, WASH) +
    shape(
      [
        [x - 8, down - 7],
        [x + 8, down - 7],
        [x + 18, down - 1],
        [x - 18, down - 1],
      ],
      MID,
      WASH,
    ) +
    ink(
      hatch(
        [
          [x + 1, down - 6],
          [x + 8, down - 6],
          [x + 16, down - 2],
          [x + 1, down - 2],
        ],
        0,
        1.6,
        0.2,
      ),
      HAIR,
    );
}

function measure() {
  if (!lampReady) return;
  const at = rect($("script")),
    text = document.createRange();
  reader.boxes = all(".passage").map((p) => {
    const words = p.lastElementChild;
    if (!words) throw new Error("A passage has no text");
    text.selectNodeContents(words);
    const r = rect(words);
    return {
      i: Number(p.dataset.i),
      p,
      top: r.top - at.top - 5,
      bottom: r.bottom - at.top + 5,
      right: max(...[...text.getClientRects()].map((q) => q.right)) - at.left,
    };
  });
  const next = aimed();
  for (const key of BEAM_KEYS) reader.stray[key] = lamp[key] - next[key];
}

function aimed(): Beam {
  const n = max(
      0,
      reader.boxes.findLastIndex((b) => lamp.y >= b.top + 14),
    ),
    a = item(reader.boxes, n),
    b = reader.boxes[n + 1] ?? a;
  const f = a === b ? 0 : smooth(a.bottom - 14, b.top + 14, lamp.y),
    both = 4 * f * (1 - f),
    top = mix(a.top, b.top, f),
    bottom = mix(a.bottom, b.bottom, f);
  return {
    top: mix(top, a.top, both * 0.5),
    bottom: mix(bottom, b.bottom, both * 0.5),
    right: mix(a.right, b.right, f),
    warm: 1 - both * 0.34,
    haze: 12 + both * 26,
  };
}

const lampGoal = () => {
  const b = boxAt(activeIndex()),
    l = item(lines(), activeIndex());
  return mix(b.top + 14, b.bottom - 14, clamp((reader.now - l.time) / lasts(l), 0, 1));
};

function shed(keep: number) {
  const goal = aimed();
  for (const key of BEAM_KEYS)
    lamp[key] = goal[key] + (reader.stray[key] = reader.stray[key] * keep || 0);
}

function moveLamp(dt: number) {
  if (!lampReady || !reader.boxes.length) return false;
  if (!lamp.held) {
    lamp.v += ((lampGoal() - lamp.y) * 170 - lamp.v * 26) * dt;
    lamp.y += lamp.v * dt;
  }
  shed(exp(-dt * 13));
  drawLamp();
  const gap = max(...BEAM_KEYS.map((key) => abs(reader.stray[key])));
  return gap > 0.3 || (!lamp.held && (abs(lamp.v) > 0.4 || abs(lampGoal() - lamp.y) > 0.3));
}

function restLamp() {
  if (!lampReady || !reader.boxes.length) return;
  lamp.y = lampGoal();
  lamp.v = 0;
  shed(0);
  drawLamp();
}

const seek = (time: number) => dispatchEvent(new CustomEvent("lampseek", { detail: time }));

const play = (on: boolean) => {
  if (reader.playing !== on) $("play").click();
};

function syncReader({ detail }: CustomEvent<ReaderChange>) {
  const { id, recording, time, playing, language, names } = detail,
    changed = reader.recording !== recording;
  reader.recording = recording;
  reader.now = time;
  reader.playing = playing;
  if (!find("#lines .now")) return;
  if (
    changed ||
    !findBox(activeIndex()) ||
    !reader.boxes[0]?.p.isConnected ||
    reader.language !== language ||
    reader.names !== names
  ) {
    reader.language = language;
    reader.names = names;
    measure();
    drawPole();
  }
  const frame = $("still");
  if (recording.kind === "Video" && (changed || !frame.firstChild)) frame.innerHTML = drawStill(id);
  if (still.matches && !lamp.held) restLamp();
  wake();
}

function releaseGrip() {
  if (!hold || !grip) return;
  const { was } = hold;
  hold = null;
  lamp.held = false;
  grip.classList.remove("held");
  play(was);
  if (still.matches) restLamp();
}

function attachLampGrip() {
  const handle = grip;
  if (!handle) return;
  handle.addEventListener("pointerdown", (e) => {
    if (hold || e.button) return;
    handle.setPointerCapture(e.pointerId);
    hold = {
      id: e.pointerId,
      off: e.clientY - lamp.y - rect($("script")).top,
      was: reader.playing,
    };
    lamp.held = true;
    play(false);
    handle.classList.add("held");
  });
  handle.addEventListener("pointermove", (e) => {
    if (!hold || e.pointerId !== hold.id) return;
    const y = e.clientY - rect($("script")).top - hold.off,
      a = item(reader.boxes, 0).top + 14,
      z = last(reader.boxes).bottom - 14,
      was = lamp.y;
    lamp.y = y < a ? a + rubber(y - a, 60) : y > z ? z + rubber(y - z, 60) : y;
    lamp.v = (lamp.y - was) * 60;
    windTape((lamp.y - was) / 30);
    const b = reader.boxes.findLast(
      (q, i) => !i || lamp.y >= (item(reader.boxes, i - 1).bottom + q.top) / 2,
    );
    if (!b) throw new Error("The lamp is over no passage");
    const l = item(lines(), b.i);
    reader.now =
      l.time + clamp((lamp.y - b.top - 14) / max(1, b.bottom - b.top - 28), 0, 0.98) * lasts(l);
    seek(reader.now);
    wake();
    if (still.matches) {
      shed(0);
      drawLamp();
    }
  });
  handle.addEventListener("pointerup", releaseGrip);
  handle.addEventListener("pointercancel", releaseGrip);
}

function syncReaderTime({ detail }: CustomEvent<number>) {
  reader.now = detail;
  if (still.matches && !lamp.held) restLamp();
  else wake();
}

function attachReaderSync() {
  addEventListener("readerchange", syncReader);
  addEventListener("readertime", syncReaderTime);
}

export { attachReaderSync, drawPole, initLamp, isLampHeld, isPlaying, measure, moveLamp, restLamp };
