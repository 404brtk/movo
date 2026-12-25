import { FLOOR_IDS } from "../floors";
import { draw } from "./backdrop";
import { startLoop, wake } from "./frame";
import { $, all, clamp, item, max, min, one, rect, round, still } from "./geometry";
import {
  attachHeroPointer,
  attachScrollSteering,
  attachSearch,
  hasFog,
  search,
  settleLight,
  turn,
} from "./hero";
import {
  attachReaderSync,
  drawPole,
  initLamp,
  isLampHeld,
  isPlaying,
  measure,
  moveLamp,
  restLamp,
} from "./lamp";
import { work } from "./laptop";
import { attachCableSwitch, attachPlugDrag, isCableMoving, layCable, swingCable } from "./plug";
import { drawBoat, drawHooks } from "./rooms/decor";
import {
  attachStethoscope,
  drawListening,
  layStethoscope,
  swingStethoscope,
} from "./rooms/listening";
import { drawShelf } from "./rooms/shelf";
import { drawTape, windTape } from "./rooms/tape";
import { attachTypewriter, drawWriter, glide, run, strike } from "./rooms/typewriter";
import { drawWindow } from "./rooms/window";
import { attachTailPointer, followTail, growTail, isTailHeld, measureTail, swayTail } from "./tail";

const seen = { top: true, capture: false, view: false, read: false, agents: false, local: false },
  headerEl = one("header"),
  navEl = one("header nav"),
  storeys = all(".gauge rect", document, SVGRectElement),
  links = all("header nav a");

const isWatched = (id: string): id is keyof typeof seen => id in seen;

let floorNow = -1,
  size = "",
  floorTops: number[] = [],
  sectionWatcher: IntersectionObserver | undefined;

function tick(dt: number) {
  let more = false;
  if (seen.top && hasFog()) more = turn(dt);
  if (isPlaying()) {
    windTape(dt);
    more = true;
  }
  if (seen.capture) more = swingStethoscope(dt) || more;
  if (seen.read || isLampHeld()) more = moveLamp(dt) || more;
  if (seen.view || isTailHeld()) more = swayTail(dt) || more;
  if (seen.agents) more = strike(dt) || more;
  if (seen.local) {
    work(dt);
    if (isCableMoving()) swingCable(dt);
    more = true;
  }
  return more;
}

function measureFloors() {
  const offset = scrollY;
  floorTops = FLOOR_IDS.map((id) => rect($(id)).top + offset);
}

function whichFloor() {
  const threshold = scrollY + 300,
    n = max(
      0,
      floorTops.findLastIndex((top) => top <= threshold),
    );
  headerEl.classList.toggle("off", scrollY > 24);
  storeys.forEach((r, i) => r.classList.toggle("lit", i === n));
  if (n === floorNow) return;
  floorNow = n;
  links.forEach((a, i) =>
    i === n ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"),
  );
  const here = item(links, min(n, links.length - 1));
  navEl.scrollTo({
    left: here.offsetLeft - (navEl.clientWidth - here.offsetWidth) / 2,
    behavior: still.matches ? "instant" : "smooth",
  });
}

function navEdges() {
  const more = navEl.scrollWidth - navEl.clientWidth - navEl.scrollLeft;
  navEl.style.setProperty("--l", `${min(18, navEl.scrollLeft)}px`);
  navEl.style.setProperty("--r", `${clamp(more, 0, 22)}px`);
}

function observeLife() {
  if (!sectionWatcher) return;
  for (const el of all("#life > div")) sectionWatcher.observe(el);
}

function redraw() {
  const page = rect($("page")),
    mark = `${page.width} ${[...FLOOR_IDS, "boat"].map((id) => round(rect($(id)).bottom - page.top)).join()}`;
  if (mark === size) return;
  const wider = size.split(" ")[0] !== String(page.width);
  size = mark;
  measureFloors();
  if (wider) {
    navEdges();
    if ($("ask").hasAttribute("data-ready")) drawShelf();
    drawBoat();
    drawHooks();
    drawListening();
    measureTail();
    if (!isTailHeld()) followTail();
  }
  glide($("jobs"));
  draw();
  observeLife();
  measure();
  drawPole();
  restLamp();
  layCable();
  layStethoscope();
  search();
}

function watchSections() {
  sectionWatcher = new IntersectionObserver((list) => {
    for (const e of list) {
      const id = e.target.id;
      if (isWatched(id)) seen[id] = e.isIntersecting;
      e.target.classList.toggle("away", !e.isIntersecting);
    }
    wake();
  });
  all("main > section, .house > section, #view, footer").forEach((s) => sectionWatcher?.observe(s));
  addEventListener("scroll", whichFloor, { passive: true });
  navEl.addEventListener("scroll", navEdges, { passive: true });
}

function mountReader() {
  initLamp();
  drawTape();
}

function attachIslandScenes() {
  const reader = $("read");
  if (reader.hasAttribute("data-ready")) mountReader();
  else reader.addEventListener("readerready", mountReader, { once: true });

  const ask = $("ask");
  if (ask.hasAttribute("data-ready")) drawShelf();
  else ask.addEventListener("askready", drawShelf, { once: true });
}

export async function initialize() {
  watchSections();
  attachSearch();
  attachHeroPointer();
  attachScrollSteering();
  attachTailPointer();
  attachReaderSync();
  attachIslandScenes();
  attachStethoscope();
  attachPlugDrag();
  attachCableSwitch();
  attachTypewriter();
  drawWindow();
  drawWriter();
  growTail();
  run(0, true);
  work(0);
  redraw();
  settleLight();
  whichFloor();
  startLoop(tick);
  await document.fonts.ready;
  redraw();
  measure();
  restLamp();
  run(0, true);
  settleLight();
  new ResizeObserver(redraw).observe($("page"));
}
