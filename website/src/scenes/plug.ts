import { plugArt } from "./art/desk";
import { bend, line, sample, span } from "./art/pen";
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
  cos,
  hypot,
  item,
  max,
  min,
  mix,
  one,
  rect,
  rubber,
  sin,
  still,
} from "./geometry";

type Knot = { x: number; y: number; px: number; py: number };

type Cable = {
  s: Point;
  over: Point[];
  ground: number;
  left: number;
  right: number;
  batter: number;
  link: number;
  long: number;
};

type PlugGrab = { id: number; dx: number; dy: number; x: number; y: number; free: boolean };

type Docking = { x: number; y: number; vx: number; vy: number };

const LINKS = 26,
  GRAVITY = 2600,
  STEP = 1 / 120,
  SOLID: Point[] = [
    [0, -11.6],
    [0, 11.6],
    [31, -11.6],
    [31, 11.6],
    [44, -6.4],
    [44, 6.4],
  ],
  WALLBOX = { deep: 27, half: 22 };

const plug = $("plug"),
  plugBody = one("svg", plug, SVGSVGElement),
  cordSvg = $("cord", SVGSVGElement);

cordSvg.innerHTML = `<path stroke-width="4.4" fill="none"/><path stroke-width="2.4" fill="none" stroke="#fff"/>`;

const cordPaths = all("path", cordSvg, SVGPathElement);

const isCableMoving = () => cord.grab !== null || cord.docking !== null || cord.calm < 0.4;

const cord: {
  cable: Cable | null;
  inside: boolean;
  grab: PlugGrab | null;
  docking: Docking | null;
  rope: Knot[];
  carry: number;
  calm: number;
  tilt: number;
  moved: number;
} = {
  cable: null,
  inside: true,
  grab: null,
  docking: null,
  rope: [],
  carry: 0,
  calm: 0,
  tilt: 0,
  moved: 0,
};

plugBody.innerHTML = plugArt;

function laid() {
  if (!cord.cable) throw new Error("The cable is used before it is laid");
  return cord.cable;
}

function room() {
  const parent = plug.offsetParent;
  if (!parent) throw new Error("The plug is not laid out");
  return rect(parent);
}

function layCable() {
  const home = scenery.cable;
  if (!home) return;
  const {
      socket: [sx, sy],
      from,
      edge,
      desk,
      floor,
      left,
      right,
    } = home,
    around = room(),
    origin = around.top - rect($("page")).top,
    side = around.left;
  const put = ([x, y]: Point): Point => [x - side, y - origin],
    s = put([sx, sy]),
    start = put([from[0], min(from[1], desk - 4)]),
    lip = put([edge, desk]),
    ground = put([0, floor])[1] - 3;
  const way = Math.sign(edge - from[0]),
    path = bend(
      [
        lip,
        [lip[0] + 5 * way, mix(lip[1], ground, 0.6)],
        [mix(lip[0], s[0], 0.3), ground],
        [mix(lip[0], s[0], 0.7), ground],
        [s[0] - 66, mix(ground, s[1], 0.45)],
        [s[0] - 36, s[1]],
      ],
      10,
    );
  let long = 0;
  for (let i = 1; i < path.length; i++) {
    const [x1, y1] = item(path, i - 1),
      [x2, y2] = item(path, i);
    long += hypot(x2 - x1, y2 - y1);
  }
  const cable: Cable = {
    s,
    over: [start, [mix(start[0], lip[0], 0.55), start[1] + 5], [lip[0] - 3 * way, lip[1] - 9]],
    ground,
    left: left - side,
    right: right - side,
    batter: home.batter,
    link: long / (LINKS - 1),
    long,
  };
  cord.cable = cable;
  const even = sample(path, cable.link * 0.999);
  cord.rope = span(LINKS - 1, (_, i) => {
    const [x, y] = item(even, min(i, even.length - 1));
    return { x, y, px: x, py: y };
  });
  if (cord.inside) seat();
  else for (let i = 0; i < 500; i++) tug(STEP, true);
  for (let i = 0; i < 240; i++) tug(STEP, true);
  drawCable();
}

function fit(t: Knot) {
  const { s, left, ground, right: wall, batter } = laid(),
    c = cos(cord.tilt),
    n = sin(cord.tilt),
    xs = SOLID.map(([x, y]) => x * c - y * n - 2),
    ys = SOLID.map(([x, y]) => x * n + y * c),
    [x, y] = [t.x, t.y];
  const right = wall + min(0, t.y + min(...ys) - s[1]) * batter;
  t.x = clamp(t.x, left + 1 - min(...xs), right - 1.2 - max(...xs));
  t.y = min(t.y, ground + 2.4 - max(...ys));
  if (!cord.docking && !(abs(t.y - s[1]) < 7 && abs(cord.tilt) < 0.3)) {
    const into = t.x + max(...xs) - (right - WALLBOX.deep),
      under = s[1] + WALLBOX.half - (t.y + min(...ys)),
      over = t.y + max(...ys) - (s[1] - WALLBOX.half);
    if (into > 0 && under > 0 && over > 0) {
      if (into <= min(under, over)) t.x -= into;
      else t.y += under < over ? under : -over;
    }
  }
  if (t.x !== x) t.px = t.x;
  if (t.y !== y) t.py = t.y;
  return { landed: t.y !== y && t.y < y };
}

const knot = (i: number) => item(cord.rope, i);

const tip = () => knot(LINKS - 1);

function seat() {
  const t = tip(),
    { s } = laid();
  [t.x, t.y] = [s[0] - 34, s[1]];
  [t.px, t.py] = [t.x, t.y];
}

function tug(dt: number, quiet = false) {
  const { ground, left, right, link } = laid(),
    fixed = cord.inside || cord.grab || cord.docking;
  for (let i = 1; i < LINKS; i++) {
    const p = knot(i);
    if (i === LINKS - 1 && fixed) continue;
    const low = p.y > ground - 1,
      drag = quiet ? 0.96 : low ? 0.86 : 0.994,
      vx = (p.x - p.px) * drag,
      vy = (p.y - p.py) * (quiet ? 0.96 : 0.996);
    [p.px, p.py] = [p.x, p.y];
    p.x += vx;
    p.y += vy + GRAVITY * dt * dt;
  }
  for (let n = 0; n < 14; n++) {
    for (let i = 1; i < LINKS; i++) {
      const a = knot(i - 1),
        b = knot(i),
        dx = b.x - a.x,
        dy = b.y - a.y,
        d = hypot(dx, dy) || 1,
        over = (d - link) / d;
      if (over < 0) continue;
      const wa = i === 1 ? 0 : i === LINKS - 1 ? 0.8 : 0.5,
        wb = i === LINKS - 1 ? (fixed ? 0 : 0.2) : 1 - wa,
        sum = wa + wb || 1;
      a.x += (dx * over * wa) / sum;
      a.y += (dy * over * wa) / sum;
      b.x -= (dx * over * wb) / sum;
      b.y -= (dy * over * wb) / sum;
    }
    for (let i = 1; i < LINKS; i++) {
      const p = knot(i);
      if (i === LINKS - 1) {
        if (!fixed) fit(p);
        continue;
      }
      p.y = min(p.y, ground);
      p.x = clamp(p.x, left, right - 4);
    }
  }
}

function bearing() {
  const t = tip(),
    a = knot(LINKS - 4);
  return atan2(t.y - a.y, t.x - a.x);
}

function drawCable() {
  const { s, ground, over } = laid(),
    t = tip(),
    landed = !cord.inside && fit(t).landed,
    near = cord.inside ? 1 : clamp(1 - hypot(t.x - s[0] + 34, t.y - s[1]) / 130, 0, 1);
  let a = bearing();
  if ((landed || t.y > ground - 14) && !cord.grab && !cord.inside)
    a = abs(a) < PI / 2 ? 0 : Math.sign(cord.tilt || 1) * PI;
  const turnBy = atan2(sin(a - cord.tilt), cos(a - cord.tilt));
  cord.tilt = mix(
    cord.tilt + turnBy * (still.matches ? 1 : 0.3),
    0,
    cord.inside ? 1 : near * near * 0.5,
  );
  cord.tilt = atan2(sin(cord.tilt), cos(cord.tilt));
  if (!cord.inside) fit(t);
  const points: Point[] = [...over, ...cord.rope.slice(0, -1).map((p): Point => [p.x, p.y])];
  points.push(
    [t.x - 8 * cos(cord.tilt), t.y - 8 * sin(cord.tilt)],
    [t.x + 2 * cos(cord.tilt), t.y + 2 * sin(cord.tilt)],
  );
  const d = line(bend(points, 3));
  item(cordPaths, 0).setAttribute("d", d);
  item(cordPaths, 1).setAttribute("d", d);
  plug.style.transform = `translate(${(t.x - 2).toFixed(1)}px,${(t.y - 32).toFixed(1)}px)`;
  plugBody.style.transform = `rotate(${(cord.tilt * 57.3).toFixed(1)}deg)`;
}

function connect(on: boolean) {
  if (cord.inside === on) return;
  cord.inside = on;
  if (on) {
    seat();
    cord.docking = null;
  }
  document.body.classList.toggle("offline", !on);
  dispatchEvent(new CustomEvent("connectionchange", { detail: on }));
  plug.setAttribute("aria-pressed", String(on));
  stir();
}

function stir() {
  cord.calm = 0;
  cord.carry = 0;
  if (still.matches) {
    for (let i = 0; i < 700; i++) tug(STEP, i > 300);
    drawCable();
  } else wake();
}

function flip(on: boolean) {
  if (on === cord.inside && !cord.docking) return;
  if (!on) {
    cord.docking = null;
    connect(false);
    const t = tip();
    [t.px, t.py] = [t.x + 2.6, t.y + 1.6];
    stir();
    return;
  }
  if (still.matches) return connect(true);
  const t = tip();
  cord.docking = { vx: 0, vy: 0, x: t.x, y: t.y };
  stir();
}

function follow(grab: PlugGrab) {
  const { s, long } = laid(),
    t = tip(),
    sx = s[0] - 34,
    sy = s[1],
    far = long * 0.985,
    start = knot(0);
  let { x, y } = grab;
  if (cord.inside) {
    const d = hypot(min(0, x - sx), y - sy);
    if (d < 30) {
      [t.x, t.y] = [sx + min(0, x - sx) * 0.16, sy + (y - sy) * 0.1];
      return;
    }
    grab.free = false;
    connect(false);
  }
  const d = hypot(x - start.x, y - start.y);
  if (d > far) {
    const k = (far + rubber(d - far, 40) * 0.4) / d;
    x = start.x + (x - start.x) * k;
    y = start.y + (y - start.y) * k;
  }
  const gone = min(hypot(x - sx, y - sy), x > sx ? abs(y - sy) * 1.6 + 8 : 1e3);
  if (gone > 64) grab.free = true;
  if (grab.free && gone < 30) {
    cord.grab = null;
    plug.classList.remove("held");
    connect(true);
    return;
  }
  [t.px, t.py] = [mix(t.px, t.x, 0.4), mix(t.py, t.y, 0.4)];
  [t.x, t.y] = [x, y];
  fit(t);
}

function swingCable(dt: number) {
  const cable = cord.cable;
  if (!cable) return false;
  cord.carry = min(0.05, cord.carry + dt);
  let most = 0;
  while (cord.carry >= STEP) {
    cord.carry -= STEP;
    const t = tip(),
      dock = cord.docking;
    if (dock) {
      const gy = cable.s[1] - dock.y,
        gx = cable.s[0] - 34 - min(26, abs(gy) * 0.6) - dock.x;
      dock.vx += (gx * 420 - dock.vx * 36) * STEP;
      dock.vy += (gy * 620 - dock.vy * 46) * STEP;
      dock.x += dock.vx * STEP;
      dock.y += dock.vy * STEP;
      [t.px, t.py, t.x, t.y] = [t.x, t.y, dock.x, dock.y];
      if (hypot(gx, gy) < 1.5) connect(true);
    }
    if (cord.grab) follow(cord.grab);
    tug(STEP);
    for (const p of cord.rope) most = max(most, hypot(p.x - p.px, p.y - p.py));
  }
  drawCable();
  cord.calm = most > 0.05 || cord.grab || cord.docking ? 0 : cord.calm + dt;
  return cord.calm < 0.4;
}

const local = (e: PointerEvent): Point => {
  const r = room();
  return [e.clientX - r.left, e.clientY - r.top];
};

function release() {
  plug.classList.remove("held");
  if (!cord.grab) return;
  cord.grab = null;
  if (cord.inside) seat();
  stir();
}

function attachPlugDrag() {
  plug.addEventListener("pointerdown", (e) => {
    if (cord.grab || e.button) return;
    plug.setPointerCapture(e.pointerId);
    const [x, y] = local(e),
      t = tip();
    cord.docking = null;
    cord.moved = 0;
    cord.grab = { id: e.pointerId, dx: t.x - x, dy: t.y - y, x: t.x, y: t.y, free: !cord.inside };
    plug.classList.add("held");
    stir();
  });
  plug.addEventListener("pointermove", (e) => {
    const grab = cord.grab;
    if (!grab || e.pointerId !== grab.id) return;
    const [x, y] = local(e);
    cord.moved += abs(x + grab.dx - grab.x) + abs(y + grab.dy - grab.y);
    [grab.x, grab.y] = [x + grab.dx, y + grab.dy];
    if (still.matches) {
      follow(grab);
      for (let i = 0; i < 30; i++) tug(STEP, true);
      drawCable();
    } else wake();
  });
  plug.addEventListener("pointerup", release);
  plug.addEventListener("pointercancel", release);
  plug.addEventListener("click", (e) => {
    if (e.detail === 0 || cord.moved < 5) flip(!cord.inside);
  });
}

function attachCableSwitch() {
  addEventListener("connectcable", (event) => flip(event.detail));
}

export { attachCableSwitch, attachPlugDrag, isCableMoving, layCable, swingCable };
