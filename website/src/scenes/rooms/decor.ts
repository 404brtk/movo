import { boat } from "../art/boat";
import { hooks } from "../art/rack";
import { $, clamp, svg } from "../geometry";

function drawBoat() {
  const berth = $("boat");
  berth.innerHTML = boat(clamp(560 / berth.clientWidth, 1, 1.7));
}

function drawHooks() {
  const { w, tall, art } = hooks(
    innerWidth < 360
      ? ["lantern"]
      : innerWidth < 700
        ? ["cap", "lantern"]
        : ["coat", "cap", "glasses", "lantern"],
  );
  $("hooks").style.width = innerWidth < 700 ? `${w * 0.68}px` : "";
  $("hooks").innerHTML = svg(w, tall, art);
}

export { drawBoat, drawHooks };
