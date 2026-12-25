import {
  heardLevel,
  readCapture,
  readMicrophone,
  setMicrophone,
  startCapture,
  stopCapture,
  subscribeCapture,
} from "../../demo/capture";
import { type CaptureSource, isCaptureSource } from "../../demo/recordings/captured";
import { seed } from "../art/pen";
import { gramophone, microphone, speaker, telephone, television } from "../art/players";
import { ledge, wiring } from "../art/ledge";
import { chestpiece, recorder, spool } from "../art/stethoscope";
import { wake } from "../frame";
import {
  type Point,
  $,
  PI,
  abs,
  all,
  atan2,
  clamp,
  fix,
  hypot,
  locale,
  max,
  min,
  mix,
  one,
  rect,
  still,
  svg,
} from "../geometry";

type Grab = { id: number; dx: number; dy: number; moved: number; docked: boolean };

type Weight = { x: number; y: number; vx: number; vy: number };

const HEAD = 0.82,
  STEM = 38 * HEAD,
  STEP = 1 / 240,
  PULSES = 3,
  REST = 90,
  ARCH = 32,
  DROP = 74,
  TAP = 5,
  FLUID: Record<string, (w: number, h: number) => string> = {
    ledge,
    recorder,
    spool,
  },
  FIXED: Record<string, { draw: () => string; view: string }> = {
    gramophone: { draw: gramophone, view: "42 4 162 208" },
    microphone: { draw: microphone, view: "70 0 100 212" },
    speaker: { draw: speaker, view: "58 4 124 208" },
    telephone: { draw: telephone, view: "22 62 176 150" },
    television: { draw: television, view: "42 8 156 204" },
  };

const room = one("#capture .in"),
  bell = $("bell"),
  tubing = $("tubing", SVGSVGElement),
  anchorMark = one(".anchor", room),
  homeMark = one(".home", room);

seed(37);
bell.innerHTML = svg(64, 64, `<g transform="translate(32 32) scale(${HEAD})">${chestpiece}</g>`);
tubing.innerHTML = `<path stroke-width="8.4"/><path stroke-width="6" stroke="#fff"/>${'<circle r="2.6" fill="var(--primary)" stroke="none"/>'.repeat(PULSES)}`;

const face = one("svg", bell, SVGSVGElement),
  tubes = all("path", tubing, SVGPathElement),
  pulses = all("circle", tubing, SVGCircleElement),
  head: Weight = { x: 0, y: 0, vx: 0, vy: 0 },
  loop: Weight = { x: 0, y: 0, vx: 0, vy: 0 };

let anchor: Point = [0, 0],
  home: Point = [0, 0],
  grab: Grab | undefined,
  greeted = false,
  flow = 0,
  carry = 0;

const sources = () =>
  all("[data-source]", room).map((button) => {
    const id = button.dataset.source ?? "";
    if (!isCaptureSource(id)) throw new Error(`Unknown sound source ${id}`);
    return { id, button };
  });

function recordedSource() {
  const capture = readCapture();
  return capture.phase === "recording" ? capture.source : undefined;
}

function tappedSource() {
  const source = recordedSource();
  return source === "microphone" ? undefined : source;
}

function centreOf(element: Element): Point {
  const outer = rect(room),
    r = rect(element);
  return [r.left - outer.left + r.width / 2, r.top - outer.top + r.height / 2];
}

function fixedArt(name: string) {
  const fixed = FIXED[name];
  if (!fixed) throw new Error(`Unknown drawing ${name}`);
  return fixed;
}

function drawListening() {
  for (const holder of all("[data-art]", room)) {
    const name = holder.dataset.art ?? "",
      fluid = FLUID[name];
    seed(23);
    if (fluid) {
      const { clientWidth: w, clientHeight: h } = holder;
      holder.innerHTML = svg(w, h, fluid(w, h));
    } else if (name === "wiring") {
      const { clientWidth: w, clientHeight: h } = holder,
        outer = rect(holder),
        top = rect(one(".board", room)).top - outer.top;
      holder.innerHTML = svg(
        w,
        h,
        wiring(
          top,
          all(".thing", one(".ledge", room)).map((thing) => {
            const r = rect(thing);
            return r.left - outer.left + r.width / 2;
          }),
        ),
      );
    } else {
      const { draw, view } = fixedArt(name);
      holder.innerHTML = svg(0, 0, draw()).replace(/viewBox="[^"]*"/, `viewBox="${view}"`);
    }
  }
}

function layStethoscope() {
  anchor = centreOf(anchorMark);
  home = centreOf(homeMark);
  if (!grab) [head.x, head.y] = target();
  settleLoop();
  drawTubing();
}

function target() {
  const tapped = tappedSource(),
    source = sources().find(({ id }) => id === tapped);
  return source ? centreOf(one(".ear", source.button)) : home;
}

function loopTarget(): Point {
  if (hypot(anchor[0] - head.x, anchor[1] - head.y) < REST)
    return [mix(anchor[0], head.x, 0.5), min(anchor[1], head.y) - ARCH];
  if (head.y > anchor[1]) return [mix(anchor[0], head.x, 0.4), head.y - DROP];
  return [mix(anchor[0], head.x, 0.94), max(head.y + 46, mix(anchor[1], head.y, 0.4))];
}

function settleLoop() {
  [loop.x, loop.y] = loopTarget();
  loop.vx = loop.vy = 0;
}

function pull(weight: Weight, [x, y]: Point, stiffness: number, damping: number) {
  weight.vx += ((x - weight.x) * stiffness - weight.vx * damping) * STEP;
  weight.vy += ((y - weight.y) * stiffness - weight.vy * damping) * STEP;
  weight.x += weight.vx * STEP;
  weight.y += weight.vy * STEP;
}

function drawTubing() {
  const dx = loop.x - head.x,
    dy = loop.y - head.y,
    long = hypot(dx, dy) || 1,
    reach = (k: number): Point => [head.x + (dx / long) * k, head.y + (dy / long) * k],
    end = reach(STEM),
    out = reach(STEM + long * 0.6),
    leaving: Point = [anchor[0], anchor[1] - max(46, (anchor[1] - head.y) * 0.5)],
    d = `M${anchor.map(fix).join(" ")}C${[...leaving, ...out, ...end].map(fix).join(" ")}`;
  for (const path of tubes) path.setAttribute("d", d);
  bell.style.transform = `translate(${head.x.toFixed(1)}px,${head.y.toFixed(1)}px)`;
  face.style.transform = `rotate(${fix((atan2(dy, dx) * 180) / PI + 90)}deg)`;
  pulses.forEach((pulse, i) => {
    const t = (flow + i / PULSES) % 1,
      u = 1 - t,
      on = (axis: 0 | 1) =>
        u ** 3 * end[axis] +
        3 * u * u * t * out[axis] +
        3 * u * t * t * leaving[axis] +
        t ** 3 * anchor[axis];
    pulse.setAttribute("transform", `translate(${fix(on(0))} ${fix(on(1))})`);
  });
}

const unrest = (weight: Weight, [x, y]: Point) =>
  hypot(weight.x - x, weight.y - y) + hypot(weight.vx, weight.vy) * 0.1;

function pumpCones() {
  const push = recordedSource() === "system" ? `scale(${fix(100 + heardLevel(locale) * 7)}%)` : "";
  for (const cone of all(".cone", room, SVGGElement)) cone.style.transform = push;
}

function swingStethoscope(dt: number) {
  const recording = tappedSource() !== undefined,
    goal = target();
  if (!greeted) {
    greeted = true;
    loop.vx = 520;
  }
  if (recording) flow = (flow + dt * 0.55) % 1;
  pumpCones();
  carry = min(0.05, carry + dt);
  while (carry >= STEP) {
    carry -= STEP;
    if (!grab) pull(head, goal, 260, 28);
    pull(loop, loopTarget(), 150, 11);
  }
  drawTubing();
  return (
    recording || grab !== undefined || unrest(head, goal) > 0.1 || unrest(loop, loopTarget()) > 0.1
  );
}

function stir() {
  if (!still.matches) return wake();
  if (!grab) [head.x, head.y] = target();
  settleLoop();
  drawTubing();
}

function sourceBeneath() {
  const outer = rect(room),
    covers = (element: Element) => {
      const r = rect(element),
        x = head.x + outer.left,
        y = head.y + outer.top;
      return x > r.left && x < r.right && y > r.top && y < r.bottom;
    };
  return sources().find(({ button }) => covers(button))?.id;
}

function highlight(near?: CaptureSource) {
  for (const { id, button } of sources()) button.classList.toggle("near", id === near);
}

function showCapture() {
  const source = recordedSource();
  for (const { id, button } of sources()) {
    const listening = id === source;
    button.classList.toggle("heard", listening);
    button.setAttribute(
      "aria-pressed",
      String(id === "microphone" ? listening || readMicrophone() : listening),
    );
  }
  room.classList.toggle("listening", source !== undefined);
  room.classList.toggle("tapping", tappedSource() !== undefined);
  stir();
}

function press(id: CaptureSource) {
  if (recordedSource() === id) stopCapture();
  else if (id === "microphone") setMicrophone(!readMicrophone());
  else startCapture(id);
}

function release(event: PointerEvent) {
  if (!grab || event.pointerId !== grab.id) return;
  const { moved, docked } = grab,
    source = event.type === "pointerup" ? sourceBeneath() : undefined;
  grab = undefined;
  bell.classList.remove("held");
  highlight();
  if (moved < TAP && event.type === "pointerup") {
    if (docked) stopCapture();
    else startCapture("call");
  } else if (source && source !== recordedSource()) startCapture(source);
  stir();
}

function attachStethoscope() {
  room.addEventListener("click", ({ target: pressed }) => {
    if (!(pressed instanceof Element)) return;
    const source = pressed.closest<HTMLElement>("[data-source]")?.dataset.source;
    if (source && isCaptureSource(source)) press(source);
  });
  bell.addEventListener("pointerdown", (event) => {
    if (grab || event.button) return;
    bell.setPointerCapture(event.pointerId);
    grab = {
      id: event.pointerId,
      dx: head.x - event.pageX,
      dy: head.y - event.pageY,
      moved: 0,
      docked: tappedSource() !== undefined,
    };
    head.vx = head.vy = 0;
    bell.classList.add("held");
    stir();
  });
  bell.addEventListener("pointermove", (event) => {
    if (!grab || event.pointerId !== grab.id) return;
    const x = clamp(event.pageX + grab.dx, 26, room.clientWidth - 26),
      y = clamp(event.pageY + grab.dy, 26, room.clientHeight - 26);
    grab.moved += abs(x - head.x) + abs(y - head.y);
    [head.x, head.y] = [x, y];
    if (grab.moved >= TAP) {
      const near = sourceBeneath();
      highlight(near);
      if (grab.docked && near !== recordedSource()) {
        grab.docked = false;
        stopCapture();
      }
    }
    stir();
  });
  bell.addEventListener("pointerup", release);
  bell.addEventListener("pointercancel", release);
  subscribeCapture(showCapture);
  showCapture();
}

export { attachStethoscope, drawListening, layStethoscope, swingStethoscope };
