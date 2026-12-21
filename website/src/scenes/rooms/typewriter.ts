import { CURVE } from "../../components/motion";
import {
  CUT,
  HAIR,
  MID,
  PAPER,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  line,
  mirror,
  oval,
  quad,
  rod,
  seed,
  shape,
  span,
  tube,
} from "../art/pen";
import { wake } from "../frame";
import {
  type Point,
  $,
  PI,
  abs,
  all,
  atan2,
  clamp,
  cos,
  exp,
  find,
  fix,
  graphemes,
  hypot,
  item,
  last,
  min,
  mix,
  one,
  rect,
  round,
  sin,
  still,
  svg,
} from "../geometry";

type TypeBar = { bar: HTMLElement; rest: string; hit: string };

type Letter = {
  el: HTMLElement;
  x: number;
  y: number;
  tick: SVGSVGElement | undefined;
  gap: boolean;
};

type Step = { t: number; go: () => void };

type Sweep = { from: number; to: number; t: number; long: number };

const HUB = 190,
  BLOW = 52,
  FEED = { left: 84, top: -330 },
  FAN: Point = [194, 346],
  RETURN = 150,
  DOWN = 0.72;

const ROWS = ["1234567890", "qwertyuiop", "asdfghjkl:", "zxcvbnm,.?"],
  SAME: Record<string, string> = { "“": "2", "”": "2", "’": "7", "'": "7" },
  REST: Point[] = [
    [3, -24],
    [8, 0],
    [13, 24],
  ];

const keys: Record<string, SVGGElement> = {},
  bars: Record<string, TypeBar> = {},
  flicks = new WeakMap<Element, Animation>(),
  struck = new WeakMap<Element, number>();

let job: { plan: Step[]; t: number; k: number; chosen: HTMLElement } | null = null;

const carriage: { x: number; y: number; goalX: number; goalY: number; sweep: Sweep | null } = {
  x: 0,
  y: 0,
  goalX: 0,
  goalY: 0,
  sweep: null,
};

const keyX = (letter: string) => {
  const j = ROWS.findIndex((r) => r.includes(letter));
  return (item(ROWS, j).indexOf(letter) - 4.5) * (78 + j * 8) + (j % 2 ? 20 : -20);
};

const across = (l: { x: number }) => HUB - FEED.left - l.x;

const down = (l: { y: number }) => BLOW - FEED.top - l.y;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const inked = (text: string) =>
  text
    .split(" ")
    .map(
      (w) =>
        `<span>${graphemes(w)
          .map((ch) => `<i>${esc(ch)}</i>`)
          .join("")}</span>`,
    )
    .join(" ");

function drawWriter() {
  seed(4);
  const c = HUB,
    T = 208,
    up = (q: readonly Point[]) => q.map(([x, y]): Point => [c + x, y]),
    both = (q: readonly Point[]) => up([...q, ...mirror(q).toReversed()]);
  let o =
    box(c - 175, T, 350, 9, CUT, PAPER) +
    box(c - 160, T + 9, 320, 24) +
    ink(
      hatch(quad(c - 158, T + 10, 316, 6), 62, 3.4, 0.2) +
        hatch(quad(c - 158, T + 12, 316, 20), 0, 5, 0.7),
      HAIR,
    );
  o =
    rod(c - 146, T + 30, c - 150, 340, 13, [13, 13, 12, 8, 11, 8, 6]) +
    rod(c + 146, T + 30, c + 150, 340, 13, [13, 13, 12, 8, 11, 8, 6]) +
    o +
    box(c - 34, T + 14, 68, 14) +
    shape(oval(c, T + 21, 3.5, 3.5), MID, WASH);
  const body = both(
    bend(
      [
        [0, 78],
        [76, 78],
        [94, 84],
        [100, 108],
        [110, 138],
        [124, 180],
        [127, 205],
        [0, 205],
      ],
      5,
    ),
  );
  o +=
    shape(body, CUT, WASH) +
    ink(
      hatch(
        up([
          [98, 100],
          [110, 136],
          [124, 180],
          [126, 203],
          [104, 203],
          [96, 150],
          [86, 100],
        ]),
        70,
        2.4,
        0.25,
      ) +
        hatch(
          up([
            [-126, 200],
            [126, 200],
            [126, 204],
            [-126, 204],
          ]),
          0,
          1.5,
          0.4,
        ),
      HAIR,
    );
  o +=
    shape([...oval(c, 124, 68, 40, 180, 360, 24), [c + 62, 130], [c - 62, 130]], MID, SHADE) +
    ink(
      span(26, (t) => {
        const a = (mix(...FAN, t) * PI) / 180;
        return line([
          [c + 64 * cos(a), 124 + 36 * sin(a)],
          [c + 17 * cos(a), 128 + 9 * sin(a)],
        ]);
      }).join(""),
      0.8,
    ) +
    ink(line(oval(c, 128, 22, 10, 180, 360)), 1.4);
  for (const d of [-1, 1])
    o +=
      shape(oval(c + d * 74, 88, 17, 6), MID) +
      ink(line(oval(c + d * 74, 88, 11, 3.8)) + line(oval(c + d * 74, 88, 4, 1.5)), HAIR);
  $("tw-body").innerHTML = svg(380, 342, o);
  o = "";
  ROWS.forEach((row, j) =>
    Array.from(row).forEach((letter, i) => {
      const w = 78 + j * 8,
        x = c - w + ((i + 0.5) * w) / 5 + (j % 2 ? 4 : -4),
        y = 140 + j * 14.5;
      o += `<g data-key="${letter}">${ink(`M${fix(x)} ${y + 3}v6`, 1.6) + shape(oval(x, y, 6.8, 5.2, 0, 360, 16), 0.9)}<text x="${fix(x)}" y="${fix(y + 2.1)}" text-anchor="middle" font-size="6" font-weight="600" stroke="none" fill="var(--line)">${letter.toUpperCase()}</text></g>`;
    }),
  );
  const keyboard = $("tw-keys");
  keyboard.innerHTML = svg(380, 342, o + `<g data-key=" ">${box(c - 46, 193, 92, 7)}</g>`);
  for (const g of all("[data-key]", keyboard, SVGGElement)) {
    const key = g.dataset.key;
    if (key === undefined) throw new Error("A typewriter key has no letter");
    keys[key] = g;
  }
  const half = 118;
  o = [-1, 1]
    .map(
      (d) =>
        box(c + (d < 0 ? -half - 8 : half), 49, 8, 10) +
        shape(quad(c + (d < 0 ? -half - 20 : half + 8), 42, 12, 24), MID, WASH) +
        ink(hatch(quad(c + (d < 0 ? -half - 20 : half + 8), 43, 12, 22), 0, 2.4, 0.1), HAIR),
    )
    .join("");
  o +=
    box(c - half, 40, half * 2, 28, MID) +
    ink(hatch(quad(c - half + 1, 54, half * 2 - 2, 13), 0, 2.2, 0.3), HAIR);
  o += `<g id="lever">${tube(`M${c - half + 4} 41L${c - half - 26} 23`, 3)}${shape(oval(c - half - 28, 21.6, 5, 5), MID, "var(--primary)")}</g>${shape(oval(c - half + 4, 41, 3.4, 3.4), MID, WASH)}`;
  $("tw-roller").innerHTML = svg(380, 342, o);
  $("tw-guide").innerHTML = svg(
    380,
    342,
    box(c - half, 66, half * 2, 9, MID, SHADE) +
      ink(hatch(quad(c - half + 1, 70, half * 2 - 2, 4), 0, 1.6, 0.3), HAIR) +
      [-99, 99]
        .map((x) =>
          shape(
            [
              [c + x - 5, 66],
              [c + x - 5, 48],
              [c + x, 44],
              [c + x + 5, 48],
              [c + x + 5, 66],
            ],
            MID,
            WASH,
          ),
        )
        .join("") +
      shape(
        [
          [c - 11, 66],
          [c - 11, 61],
          [c + 11, 61],
          [c + 11, 66],
        ],
        MID,
        WASH,
      ),
  );
  const letters = Array.from(ROWS.slice(1).join("")).toSorted((a, b) => keyX(a) - keyX(b)),
    typeBars = $("tw-bars");
  typeBars.innerHTML = letters.map(() => "<i></i>").join("");
  const arms = all("i", typeBars);
  letters.forEach((letter, i) => {
    const a = (mix(...FAN, i / (letters.length - 1)) * PI) / 180,
      foot: Point = [c + 17 * cos(a), 128 + 9 * sin(a)],
      lean = ([x, y]: Point): Point => [
        atan2(x - foot[0], foot[1] - y) * 57.3,
        hypot(x - foot[0], y - foot[1]),
      ];
    const [rest, low] = lean([c + 64 * cos(a), 124 + 36 * sin(a)]),
      [hit, long] = lean([c, BLOW + 5]),
      bar = item(arms, i);
    Object.assign(bar.style, {
      left: `${fix(foot[0] - 1.5)}px`,
      top: `${fix(foot[1] - long)}px`,
      height: `${fix(long)}px`,
    });
    bars[letter] = {
      bar,
      rest: `rotate(${fix(rest)}deg) scaleY(${(low / long).toFixed(3)})`,
      hit: `rotate(${fix(hit)}deg)`,
    };
  });
}

const keyOf = (letter: string) => {
  const k = SAME[letter] || letter.toLowerCase().normalize("NFD").charAt(0).replace("ł", "l");
  return keys[k] ? k : ".";
};

function flick(el: Element, frames: Keyframe[], duration: number) {
  flicks.get(el)?.cancel();
  flicks.set(el, el.animate(frames, { duration, easing: "cubic-bezier(.3,0,.3,1)" }));
}

const small = (i: number, turn: number, tall: number) =>
  `translateX(${item(REST, i)[0]}px) rotate(${turn}deg) scaleY(${tall})`;

function strikeButton(k: string) {
  if (!job) return;
  const i = keyX(k) < -38 ? 0 : keyX(k) > 38 ? 2 : 1,
    bar = item(all(".strikes i", job.chosen), i),
    swing = item(REST, i)[1];
  if (performance.now() - (struck.get(bar) ?? 0) < 105) return;
  struck.set(bar, performance.now());
  flick(
    bar,
    [
      { transform: small(i, swing, DOWN) },
      { transform: small(i, swing * -0.4, 1.4), offset: 0.38 },
      { transform: small(i, swing, DOWN) },
    ],
    170,
  );
}

function press(letter: string) {
  const k = keyOf(letter),
    type = bars[k],
    key = keys[k];
  if (key)
    flick(
      key,
      [
        { transform: "none" },
        { transform: "translateY(4px)", offset: 0.42 },
        { transform: "none" },
      ],
      120,
    );
  if (!type) return;
  strikeButton(k);
  flick(
    type.bar,
    [
      { transform: type.rest, opacity: 1 },
      { transform: type.hit, opacity: 1, offset: 0.48 },
      { transform: type.rest, opacity: 1 },
    ],
    96,
  );
}

function parseLog(text: string | undefined) {
  const log: unknown = JSON.parse(text ?? "null");
  if (!Array.isArray(log) || !log.every((entry): entry is string => typeof entry === "string"))
    throw new Error("A typewriter job needs a list of steps");
  return log;
}

function required(value: string | null | undefined, name: string) {
  if (value == null) throw new Error(`A typewriter job has no ${name}`);
  return value;
}

function lastSheet() {
  const sheet = $("tw-feed").lastElementChild;
  if (!(sheet instanceof HTMLElement)) throw new Error("The typewriter has no sheet");
  return sheet;
}

function placeCarriage() {
  $("tw-carriage").style.transform = `translateX(${carriage.x.toFixed(2)}px)`;
  lastSheet().style.transform = `translateY(${carriage.y.toFixed(2)}px)`;
}

const pushLever = () =>
  flick(
    $("lever", SVGGElement),
    [
      { transform: "none" },
      { transform: "rotate(34deg)", offset: 0.3 },
      { transform: "rotate(34deg)", offset: 0.6 },
      { transform: "none" },
    ],
    260,
  );

function run(i: number, quick = false) {
  const jobs = all("#jobs .q"),
    chosen = item(jobs, i);
  const q = required(chosen.firstElementChild?.textContent, "question"),
    log = parseLog(chosen.dataset.log),
    end = required(chosen.dataset.result, "result");
  const feed = $("tw-feed"),
    old = feed.lastElementChild,
    sheet = document.createElement("div");
  jobs.forEach((b) => b.setAttribute("aria-pressed", String(chosen === b)));
  glide($("jobs"));
  jobs.forEach((b) => b.classList.remove("busy", "done"));

  sheet.className = "sheet";
  sheet.innerHTML = `<p class="you">${inked(q)}</p>${log.map((t) => `<p class="did"><svg class="i" viewBox="0 0 24 24"><path d="M5 14L8.5 17.5L19 6.5"/></svg>${inked(t)}</p>`).join("")}<p class="end">${inked(end)}</p>`;
  feed.append(sheet);
  const base = rect(sheet),
    scale = base.width / sheet.offsetWidth,
    letters = all("i", sheet).map((el): Letter => {
      const r = rect(el),
        paragraph = el.closest("p"),
        endsLine = !el.nextSibling && !el.parentNode?.nextSibling;
      return {
        el,
        x: ((r.left + r.right) / 2 - base.left) / scale,
        y: ((r.top + r.bottom) / 2 - base.top) / scale,
        tick: endsLine && paragraph ? find(".i", paragraph, SVGSVGElement) : undefined,
        gap: !el.nextSibling,
      };
    });
  const done = { x: 0, y: round(down(last(letters)) - 44) },
    summary = `${log.join(". ")}. ${end}`;
  if (quick || still.matches) {
    job = null;
    old?.remove();
    sheet.classList.add("done");
    Object.assign(carriage, { ...done, goalX: 0, goalY: done.y, sweep: null });
    if (!quick) {
      chosen.classList.add("done");
      $("typed").textContent = summary;
    }
    return placeCarriage();
  }
  $("typed").textContent = summary;
  if (old) {
    all(".sheet", feed)
      .slice(0, -2)
      .forEach((s) => s.remove());
    const y = carriage.y;
    old.getAnimations().forEach((a) => a.cancel());
    old.animate(
      [
        { transform: `translateY(${y}px)`, opacity: 1 },
        { transform: `translateY(${y - 150}px)`, opacity: 0 },
      ],
      { duration: 200, easing: CURVE, fill: "forwards" },
    ).onfinish = () => old.remove();
  }
  const first = item(letters, 0),
    returns = letters.filter((l, n) => n && l.y - item(letters, n - 1).y > 8).length,
    beat = clamp((5150 - returns * RETURN) / letters.length, 22, 36);
  carriage.y = down(first) + 34;
  Object.assign(carriage, {
    goalY: down(first),
    sweep: { from: carriage.x, to: across(first), t: 0, long: 0.2 },
  });
  const plan: Step[] = [];
  let t = 240;
  letters.forEach((l, n) => {
    const next = letters[n + 1],
      ch = l.el.textContent ?? "";
    plan.push(
      { t: t - 46, go: () => press(ch) },
      {
        t,
        go: () => {
          l.el.style.opacity = "1";
          l.tick?.classList.add("on");
          if (next && next.y - l.y < 8) carriage.goalX = across(next);
        },
      },
    );
    if (next && next.y - l.y > 8) {
      plan.push({
        t: t + 34,
        go: () => {
          carriage.sweep = { from: carriage.x, to: across(next), t: 0, long: RETURN / 1000 - 0.03 };
          carriage.goalY = down(next);
          pushLever();
        },
      });
      t += RETURN + beat;
    } else {
      if (l.gap && next) {
        plan.push({ t: t + beat - 46, go: () => press(" ") });
        t += beat * 0.5;
      }
      t += beat * (0.62 + Math.random() * 0.66) + (/[.,]/.test(ch) ? beat * 1.2 : 0);
    }
  });
  plan.push({
    t: t + 180,
    go: () => {
      carriage.sweep = { from: carriage.x, to: 0, t: 0, long: 0.34 };
      carriage.goalY = done.y;
      pushLever();
    },
  });
  plan.sort((a, b) => a.t - b.t);
  job = { plan, t: 0, k: 0, chosen };
  chosen.classList.add("busy");
  $("machine").classList.add("busy");
  wake();
}

function strike(dt: number) {
  if (!job && !carriage.sweep && abs(carriage.y - carriage.goalY) < 0.05) {
    if (carriage.y !== carriage.goalY) {
      carriage.y = carriage.goalY;
      placeCarriage();
    }
    $("machine").classList.remove("busy");
    return false;
  }
  if (job) {
    job.t += dt * 1000;
    while ((job.plan[job.k]?.t ?? Infinity) <= job.t) item(job.plan, job.k++).go();
    if (job.k >= job.plan.length) {
      job.chosen.classList.replace("busy", "done");
      job = null;
    }
  }
  const w = carriage.sweep;
  if (w) {
    w.t = min(1, w.t + dt / w.long);
    carriage.x = mix(w.from, w.to, w.t * w.t * (3 - 2 * w.t));
    if (w.t === 1) {
      carriage.goalX = w.to;
      carriage.sweep = null;
    }
  } else carriage.x += (carriage.goalX - carriage.x) * (1 - exp(-dt * 75));
  carriage.y += (carriage.goalY - carriage.y) * (1 - exp(-dt * 26));
  placeCarriage();
  return true;
}

function glide(group: HTMLElement) {
  const thumb = one(".thumb", group),
    b = find("[aria-pressed=true]", group);
  thumb.hidden = !b;
  if (b)
    Object.assign(thumb.style, {
      width: `${b.offsetWidth}px`,
      height: `${b.offsetHeight}px`,
      transform: `translate(${b.offsetLeft}px,${b.offsetTop}px)`,
    });
}

function attachTypewriter() {
  const machine = $("machine");
  new IntersectionObserver(
    (list, watcher) => {
      if (list.some((entry) => entry.isIntersecting)) {
        watcher.disconnect();
        if (!job && !still.matches) run(0);
      }
    },
    { threshold: 0.7 },
  ).observe(machine);
  $("jobs").addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest("[data-q]") : null;
    if (!(b instanceof HTMLElement)) return;
    run(Number(b.dataset.q));
    const r = rect(machine);
    if (innerWidth < 900 && (r.bottom > innerHeight || r.top < 60))
      machine.scrollIntoView({ block: "end", behavior: still.matches ? "instant" : "smooth" });
  });
}

export { attachTypewriter, drawWriter, glide, run, strike };
