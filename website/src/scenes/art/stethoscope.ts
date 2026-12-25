import { PI, cos, fix, min, sin } from "../geometry";
import {
  CUT,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  box,
  hatch,
  ink,
  line,
  oval,
  quad,
  rod,
  shape,
  span,
  tube,
} from "./pen";

const LEGS = 40,
  LANES = [56, 158],
  PAPER_TOP = 14,
  PAPER_FOOT = 250,
  STEP = 122;

const chestpiece =
  `<circle class="halo" r="30"/>` +
  box(-4, -40, 8, 18) +
  box(-6.5, -32, 13, 8, MID, SHADE) +
  shape(oval(0, 0, 24, 24, 0, 360, 44), CUT) +
  `<circle r="21.2" stroke-width="3.4" stroke-dasharray=".6 3.83"/>` +
  shape(oval(0, 0, 18.5, 18.5, 0, 360, 40), MID, "var(--highlight-strong)") +
  ink(hatch(oval(4, 4, 12, 12, -50, 140, 16), -45, 2.8, 0.2), HAIR) +
  ink(line(oval(0, 0, 14, 14, 195, 255, 8)), 2, "none", 'stroke="#fff"') +
  shape(oval(0, 0, 4, 4, 0, 360, 16), MID, "var(--primary)");

const ticks = (
  x: number,
  y: number,
  [from, to]: [number, number],
  [near, far]: [number, number],
  n: number,
) =>
  span(n, (t) => {
    const a = ((from + (to - from) * t) * PI) / 180;
    return line([
      [x + near * cos(a), y + near * sin(a)],
      [x + far * cos(a), y + far * sin(a)],
    ]);
  }).join("");

const dial = (x: number, y: number, r: number) =>
  shape(oval(x, y, r, r, 0, 360, 48), CUT, WASH) +
  shape(oval(x, y, r - 4, r - 4, 0, 360, 44), MID) +
  ink(ticks(x, y, [145, 215], [r - 9, r - 5.5], 8), HAIR) +
  ink(line(oval(x, y, r - 9, r - 9, 145, 215, 12)), HAIR) +
  ink(hatch(oval(x, y, r - 7, r - 7, -62, 62, 16), 90, 2.6, 0.3), HAIR);

function wheel(x: number, y: number, r: number) {
  const holes = span(2, (t) => {
    const a = (t * 4 * PI) / 3 - PI / 2;
    return shape(
      oval(x + r * 0.54 * cos(a), y + r * 0.54 * sin(a), r * 0.21, r * 0.21, 0, 360, 20),
      MID,
      SHADE,
    );
  }).join("");
  return (
    shape(oval(x, y, r, r, 0, 360, 44), CUT, WASH) +
    `<g class="reel">${
      shape(oval(x, y, r - 4, r - 4, 0, 360, 40), HAIR, PAPER) +
      holes +
      ink(ticks(x, y, [0, 340], [r - 3.4, r - 0.8], 17), HAIR) +
      shape(oval(x, y, r * 0.17, r * 0.17, 0, 360, 20), MID, "var(--primary)")
    }</g>`
  );
}

const cabinet = (x: number, y: number, w: number, h: number) =>
  box(x, y, w, h, CUT, WASH) +
  box(x + 6, y + 13, w - 12, h - 26) +
  ink(
    hatch(quad(x + 1, y + 8, w - 2, 5), 62, 3, 0.2) +
      hatch(quad(x + 6, y + 14, w - 12, h - 28), 0, 6.4, 0.55) +
      hatch(quad(x + w - 6, y + 13, 5, h - 26), 90, 1.8, 0.2),
    HAIR,
  ) +
  box(x - 4, y, w + 8, 7, CUT, WASH);

const leg = (x: number, base: number, floor: number) =>
  rod(x, base, x, floor, 9, [9, 12, 12, 7, 10, 8, 6]);

function recorder(w: number, h: number) {
  const base = h - LEGS,
    step = base - STEP,
    tower = w * 0.53,
    pivot = tower / 2,
    rest = w * 0.155,
    socket = w * 0.41,
    low = w - tower - 4,
    mast = tower + (w - tower) / 2,
    jack = w - 17,
    reel = min(27, low * 0.31),
    knob = min(12, tower * 0.13),
    lead = `M${fix(mast)} ${step - 5}C${jack - 2} ${step - 7} ${jack + 6} ${step - 2} ${jack + 5} ${step + 12}S${jack} ${step + 20} ${jack} ${step + 30}`;
  return (
    ink(hatch(oval(w / 2 + 6, h - 1, w * 0.52, 3), 0, 1.6, 0.6), HAIR) +
    leg(16, base, h - 1) +
    leg(w - 14, base, h - 1) +
    cabinet(tower, step, low, base - step) +
    wheel(tower + low * 0.43, base - reel - 25, reel) +
    shape(oval(jack, step + 32, 5, 5), MID, SHADE) +
    box(jack - 3, step + 23, 6, 8, MID, "var(--primary)") +
    tube(lead, 2.2) +
    ink(lead, 2.2, "none", 'class="current"') +
    box(rest - 4, -9, 8, 9, MID, SHADE) +
    shape(
      [...oval(rest, -32, 22, 22, 28, 152, 20), ...oval(rest, -32, 26.5, 26.5, 152, 28, 20)],
      MID,
      WASH,
    ) +
    box(socket - 9, -7, 18, 7, MID, SHADE) +
    box(socket - 6, -15, 12, 8) +
    cabinet(5, 0, tower - 5, base) +
    LANES.map((y) => dial(pivot + 2, y, min(28, tower * 0.31))).join("") +
    box(pivot - tower * 0.25, 90, tower * 0.5, 34) +
    ink(
      span(4, (t) => `M${fix(pivot - tower * 0.18)} ${fix(95 + t * 24)}h${fix(tower * 0.36)}`).join(
        "",
      ),
      1.4,
    ) +
    ink(ticks(pivot, 219, [140, 400], [knob + 2.5, knob + 5], 8), HAIR) +
    shape(oval(pivot, 219, knob, knob), MID, WASH) +
    `<g class="knob">${ink(`M${fix(pivot)} 219v${fix(3 - knob)}`, 2)}</g>` +
    box(1, base - 7, w - 2, 7, CUT, SHADE) +
    box(0, PAPER_TOP - 4, 9, PAPER_FOOT - PAPER_TOP + 8, MID, SHADE) +
    box(-1.5, PAPER_TOP - 1, 4, PAPER_FOOT - PAPER_TOP + 2, MID, "var(--line)")
  );
}

function spool(w: number, h: number) {
  const x = w / 2,
    r = w / 2 - 1.5,
    roll = r - 3.5,
    lid = PAPER_TOP - 4,
    seat = PAPER_FOOT + 4,
    flange = (y: number) =>
      shape([...oval(x, y, r, 4, 180, 360, 16), ...oval(x, y + 4, r, 4, 0, 180, 16)], MID, SHADE) +
      shape(oval(x, y, r, 4, 0, 360, 30), MID, PAPER);
  return (
    ink(hatch(oval(x + 5, h - 1, r + 4, 3), 0, 1.6, 0.6), HAIR) +
    box(x - 3, seat, 6, h - seat - 8, MID, WASH) +
    ink(hatch(quad(x + 0.5, seat + 10, 2.5, h - seat - 20), 90, 1.3, 0.2), HAIR) +
    shape(oval(x, h - 6, r, 5), CUT, SHADE) +
    shape(oval(x, h - 8.5, r, 5), CUT) +
    shape(oval(x, h - 10, 6.5, 2.2), MID, SHADE) +
    box(x - 4.5, seat + 9, 9, 6, MID, SHADE) +
    flange(seat - 2) +
    box(x - roll, lid + 6, roll * 2, seat - lid - 8, CUT) +
    ink(
      hatch(quad(x + roll * 0.34, lid + 8, roll * 0.62, seat - lid - 12), 90, 2.2, 0.15) +
        hatch(quad(x - roll * 0.92, lid + 8, roll * 0.22, seat - lid - 12), 90, 2.2, 0.6),
      HAIR,
    ) +
    flange(lid) +
    ink(
      line(oval(x, lid, r * 0.68, 2.6, 0, 360, 30)),
      1.3,
      "none",
      'class="orbit" pathLength="100"',
    ) +
    box(x - 2.5, lid - 8, 5, 8, MID, WASH) +
    shape(oval(x, lid - 11, 4.4, 4.4), MID, "var(--primary)")
  );
}

export { chestpiece, recorder, spool };
