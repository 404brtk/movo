import { sceneText } from "../i18n/scenes";
import { bend, line, sample, span } from "./art/pen";
import { wake } from "./frame";
import {
  type Point,
  $,
  abs,
  all,
  atan2,
  cos,
  exp,
  fix,
  hypot,
  item,
  locale,
  max,
  min,
  mix,
  rect,
  rubber,
  sin,
  sqrt,
  still,
} from "./geometry";

type Joint = { x: number; y: number; px: number; py: number };

type Grab = {
  i: number;
  x: number;
  y: number;
  pointer?: { id: number; dx: number; dy: number };
};

const TAIL = 18,
  STEP = 1 / 120;

const tail: {
  p: Joint[];
  rest: number[];
  bones: number[];
  link: number;
  stretch: number;
  spin: number;
  grab: Grab | null;
  script: ((dt: number) => void) | null;
  most: number;
  t: number;
  root: Point;
  s: number;
} = {
  p: [],
  rest: [],
  bones: [],
  link: 0,
  stretch: 1,
  spin: 0,
  grab: null,
  script: null,
  most: 0,
  t: 0,
  root: [0, 0],
  s: 1,
};

const handle = $("tail");

let art: { skin: SVGPathElement; bands: SVGPathElement; fur: SVGPathElement } | undefined,
  carry = 0,
  moodTimer: ReturnType<typeof setTimeout> | undefined,
  patience = 1,
  lastPull = 0,
  viewWidth = 260;

const isTailHeld = () => tail.grab !== null;

function measureTail() {
  viewWidth = $("view").clientWidth || 260;
}

const joint = (i: number) => item(tail.p, i);

function paintTail() {
  const s = tail.s,
    mid = bend(
      tail.p.map((q): Point => [q.x, q.y]),
      5,
    ),
    n = mid.length - 1,
    thin = 1 / sqrt(max(0.8, tail.stretch)),
    left: Point[] = [],
    right: Point[] = [];
  let bands = "",
    hair = "";
  const edge = mid.map(([x, y], i): [Point, Point] => {
    const a = item(mid, max(0, i - 1)),
      b = item(mid, min(n, i + 1)),
      d = atan2(b[1] - a[1], b[0] - a[0]),
      t = i / n,
      w = (4.7 - 1.5 * t) * s * thin * (t > 0.95 ? sqrt(max(0, (1 - t) / 0.05)) : 1);
    return [
      [x - sin(d) * w, y + cos(d) * w],
      [x + sin(d) * w, y - cos(d) * w],
    ];
  });
  const side = (i: number, k: 0 | 1) => item(edge, i)[k];
  edge.forEach(([l, r], i) => {
    left.push(l);
    right.push(r);
    if (i % 10 === 5 && i < n - 5)
      bands += line([l, side(i + 2, 0), side(i + 4, 0), side(i + 4, 1), side(i + 2, 1), r]) + "Z";
    if (i % 3 === 1 && i < n) {
      const [farLeft, farRight] = item(edge, min(n, i + 2));
      hair +=
        line([[mix(l[0], r[0], 0.62), mix(l[1], r[1], 0.62)], farRight]) +
        line([l, [mix(farLeft[0], farRight[0], 0.22), mix(farLeft[1], farRight[1], 0.22)]]);
    }
  });
  bands += line([...left.slice(-12), ...right.slice(-12).toReversed()]) + "Z";
  if (!art) {
    const [skin, stripes, fur] = all("#tailart path", document, SVGPathElement);
    if (!skin || !stripes || !fur) throw new Error("The tail art is missing its paths");
    art = { skin, bands: stripes, fur };
  }
  art.skin.setAttribute("d", line([...left, ...right.toReversed()]));
  art.bands.setAttribute("d", bands);
  art.fur.setAttribute("d", hair);
}

function followTail() {
  if (tail.grab && !tail.script) return;
  const k = viewWidth / 260,
    q = joint(TAIL - 6);
  handle.style.transform = `translate(${fix(q.x * k - 28)}px,${fix(q.y * k - 34)}px)`;
}

function seatTail(x: number, y: number, s: number) {
  tail.s = s;
  tail.root = [x + 17 * s, y - 8 * s];
}

function growTail() {
  const curve = bend(
    (
      [
        [0, 0],
        [17, 1],
        [27, 9],
        [28, 27],
        [23, 46],
        [22, 66],
        [28, 80],
        [39, 80],
        [42, 71],
      ] satisfies Point[]
    ).map(([a, b]): Point => [a * tail.s, b * tail.s]),
    10,
  );
  let long = 0;
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = item(curve, i - 1),
      [x2, y2] = item(curve, i);
    long += hypot(x2 - x1, y2 - y1);
  }
  tail.link = long / (TAIL - 1);
  const even = sample(curve, tail.link * 0.998);
  tail.rest = span(TAIL - 2, (_, i) => {
    const [x1, y1] = item(even, i),
      [x2, y2] = item(even, i + 1);
    return atan2(y2 - y1, x2 - x1);
  });
  tail.bones = tail.rest.map((a, i) => {
    if (!i) return 0;
    const before = item(tail.rest, i - 1);
    return max(0.46, abs(atan2(sin(a - before), cos(a - before))) + 0.14);
  });
  tail.p = posed(0).map(([x, y]) => ({ x, y, px: x, py: y }));
  paintTail();
}

function posed(t: number) {
  let [x, y] = tail.root,
    turn = 0;
  const out: Point[] = [[x, y]],
    sway = still.matches ? 0 : 1;
  tail.rest.forEach((a, i) => {
    const k = i / (TAIL - 2);
    turn +=
      sway *
      (sin(t * 0.9 - k * 1.6) * 0.016 * k +
        sin(t * 2.6 - k * 2.4) * max(0, sin(t * 0.41)) * 0.085 * k ** 3);
    x += cos(a + turn) * tail.link;
    y += sin(a + turn) * tail.link;
    out.push([x, y]);
  });
  return out;
}

function pull(a: Joint, b: Joint, rest: number, wa: number, pushOnly: boolean) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    d = hypot(dx, dy) || 1,
    off = (d - rest) / d;
  if (pushOnly && off >= 0) return;
  a.x += dx * off * wa;
  a.y += dy * off * wa;
  b.x -= dx * off * (1 - wa);
  b.y -= dy * off * (1 - wa);
}

function tugTail(dt: number) {
  const { grab, link } = tail,
    goal = posed(tail.t),
    n = TAIL - 1;
  let hand: Point | undefined;
  tail.t += dt;
  if (grab) {
    const dx = grab.x - tail.root[0],
      dy = grab.y - tail.root[1],
      d = hypot(dx, dy) || 1,
      reach = grab.i * link,
      far = d > reach ? reach + rubber(d - reach, 120) : d;
    hand = [tail.root[0] + (dx / d) * far, tail.root[1] + (dy / d) * far];
    tail.stretch += (max(1, far / reach) - tail.stretch) * (1 - exp(-dt * 40));
    tail.spin = 0;
    const [gx, gy] = item(goal, grab.i),
      ox = hand[0] - gx,
      oy = hand[1] - gy;
    for (let i = grab.i + 1; i <= n; i++) {
      const [x, y] = item(goal, i);
      goal[i] = [x + ox, y + oy];
    }
  } else {
    tail.spin += ((1 - tail.stretch) * 420 - tail.spin * 13) * dt;
    tail.stretch += tail.spin * dt;
  }
  for (let i = 1; i <= n; i++) {
    const q = joint(i),
      [gx, gy] = item(goal, i),
      k = i / n,
      force = grab ? (i > grab.i ? 900 : 26 + 300 * (1 - k) ** 4) : 95 + 260 * (1 - k) ** 3,
      air = exp(-dt * (grab ? 9 : 4.2)),
      vx = (q.x - q.px) * air,
      vy = (q.y - q.py) * air;
    [q.px, q.py] = [q.x, q.y];
    q.x += vx + (gx - q.x) * force * dt * dt;
    q.y += vy + ((gy - q.y) * force + (grab ? 260 : 0)) * dt * dt;
  }
  for (let r = 0; r < 12; r++) {
    if (grab && hand) {
      const q = joint(grab.i);
      [q.x, q.y] = [mix(q.x, hand[0], 0.8), mix(q.y, hand[1], 0.8)];
    }
    for (let i = 1; i <= n; i++)
      pull(
        joint(i - 1),
        joint(i),
        link * (grab && i > grab.i ? 1 : tail.stretch),
        i === 1 ? 0 : 0.5,
        false,
      );
    if (!grab)
      for (let i = 1; i < n; i++)
        pull(
          joint(i - 1),
          joint(i + 1),
          2 * link * tail.stretch * cos(item(tail.bones, i) / 2),
          i === 1 ? 0 : 0.5,
          true,
        );
  }
}

function swayTail(dt: number) {
  carry = min(0.05, carry + dt);
  while (carry >= STEP) {
    carry -= STEP;
    tail.script?.(STEP);
    tugTail(STEP);
  }
  paintTail();
  followTail();
  return true;
}

function annoy() {
  const since = (performance.now() - lastPull) / 1000;
  lastPull = performance.now();
  patience = min(1, patience + since * 0.03);
  if (Math.random() < patience * 0.55) {
    patience *= 0.5;
    return twitch();
  }
  patience = min(1, patience + 0.25);
  const view = $("view").classList,
    miaow = $("miaow");
  clearTimeout(moodTimer);
  moodTimer = setTimeout(
    () => {
      view.add("cross");
      miaow.textContent = sceneText[locale].catLooksBack;
      moodTimer = setTimeout(() => {
        view.remove("cross");
        miaow.textContent = "";
      }, 1700);
    },
    still.matches ? 0 : 130,
  );
}

function twitch() {
  if (!still.matches)
    all(".ear", $("view"), SVGGElement).forEach((e, i) =>
      e.animate(
        [
          { transform: "none" },
          { transform: `rotate(${i ? 16 : -16}deg)`, offset: 0.3 },
          { transform: "none", offset: 0.55 },
          { transform: `rotate(${i ? 9 : -9}deg)`, offset: 0.75 },
          { transform: "none" },
        ],
        { duration: 420, delay: i * 60, easing: "ease-out" },
      ),
    );
}

const inView = (e: PointerEvent): Point => {
  const r = rect($("view")),
    k = r.width / 260;
  return [(e.clientX - r.left) / k, (e.clientY - r.top) / k];
};

const strain = (g: Grab) => hypot(g.x - tail.root[0], g.y - tail.root[1]) - g.i * tail.link;

function letGo() {
  if (!tail.grab) return;
  const hard = tail.most;
  tail.grab = null;
  handle.classList.remove("held");
  if (hard > 26) annoy();
  else if (hard > -30) twitch();
  if (still.matches) growTail();
  wake();
}

function attachTailPointer() {
  handle.addEventListener("pointerdown", (e) => {
    if (tail.grab || e.button) return;
    handle.setPointerCapture(e.pointerId);
    const [x, y] = inView(e),
      distance = (q: Joint) => hypot(q.x - x, q.y - y);
    let i = 6;
    tail.p.forEach((q, n) => {
      if (n > 6 && distance(q) < distance(joint(i))) i = n;
    });
    const q = joint(i);
    tail.script = null;
    tail.grab = { i, x: q.x, y: q.y, pointer: { id: e.pointerId, dx: q.x - x, dy: q.y - y } };
    tail.most = -99;
    handle.classList.add("held");
    wake();
  });
  handle.addEventListener("pointermove", (e) => {
    const g = tail.grab;
    if (!g?.pointer || g.pointer.id !== e.pointerId) return;
    const [x, y] = inView(e);
    [g.x, g.y] = [x + g.pointer.dx, y + g.pointer.dy];
    tail.most = max(tail.most, strain(g));
    if (still.matches) {
      for (let i = 0; i < 40; i++) tugTail(STEP);
      paintTail();
    }
  });
  handle.addEventListener("pointerup", letGo);
  handle.addEventListener("pointercancel", letGo);
  handle.addEventListener("click", (e) => {
    if (e.detail || tail.grab) return;
    const q = joint(TAIL - 4),
      from: Point = [q.x, q.y],
      grab: Grab = { i: TAIL - 4, x: q.x, y: q.y };
    let t = 0;
    tail.grab = grab;
    tail.most = 60;
    if (still.matches) return letGo();
    tail.script = (dt) => {
      t += dt / 0.34;
      const k = min(1, t);
      grab.x = from[0] + 14 * k;
      grab.y = from[1] + 74 * k * (2 - k);
      if (t >= 1.15) {
        tail.script = null;
        letGo();
      }
    };
    wake();
  });
}

export { attachTailPointer, followTail, growTail, isTailHeld, measureTail, seatTail, swayTail };
