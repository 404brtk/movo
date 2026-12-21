import { clamp, still } from "./geometry";

type Tick = (seconds: number) => boolean;

let frame = 0,
  last = 0,
  animate: Tick | undefined;

function startLoop(tick: Tick) {
  animate = tick;
  wake();
}

function wake() {
  if (animate && !frame && !document.hidden && !still.matches) {
    last = performance.now();
    frame = requestAnimationFrame(nextFrame);
  }
}

function nextFrame(time: number) {
  frame = 0;
  if (!animate || document.hidden || still.matches) return;
  const dt = clamp((time - last) / 1000, 0, 0.05);
  last = time;
  if (animate(dt) && !frame) frame = requestAnimationFrame(nextFrame);
}

document.addEventListener("visibilitychange", wake);
still.addEventListener("change", wake);

export { startLoop, wake };
