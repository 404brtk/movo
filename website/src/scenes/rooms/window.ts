import {
  CUT,
  HAIR,
  box,
  hatch,
  ink,
  line,
  oval,
  quad,
  rnd,
  seed,
  shape,
  stipple,
  tube,
} from "../art/pen";
import { sea, ship } from "../art/sea";
import { cat } from "../art/cat";
import { seatTail } from "../tail";
import { type Point, $, fix, item, max, min, mix, sqrt, svg } from "../geometry";

function drawWindow() {
  const x = 44,
    y = 30,
    w = 172,
    h = 226,
    r = w / 2,
    cx = x + r,
    top = y + r,
    H = y + h * 0.62;
  const frame = (k: number): Point[] => [
    [x + k, y + h],
    ...oval(cx, top, r - k, r - k, 180, 360),
    [x + w - k, y + h],
  ];
  seed(21);
  let o = "",
    d = "";
  for (let i = 0; i < 9; i++) {
    const a = 180 + i * 20,
      b = a + 20,
      q = [
        ...oval(cx, top, r + (i % 2 ? 20 : 26), r + (i % 2 ? 20 : 26), a, b, 4),
        ...oval(cx, top, r, r, b, a, 4),
      ];
    o += shape(q);
    if (i > 4) d += hatch(q, 60, 4, 0.4);
  }
  for (let i = 0, v = top; v < y + h - 6; i++, v += 26)
    for (const s of [-1, 1]) {
      const l = i % 2 ? 20 : 34,
        q = quad(s < 0 ? x - l : x + w, v, l, min(26, y + h - v));
      o += shape(q);
      if (s > 0 && i % 3) d += hatch(q, 60, 4.2, 0.4);
      else if (i % 3 === 1) {
        const [qx, qy] = item(q, 0);
        d += stipple(qx, qy, l, 24, 8);
      }
    }
  o +=
    ink(d, HAIR) +
    `<clipPath id="pane"><path d="${line(frame(2))}Z"/></clipPath><g clip-path="url(#pane)"><path d="${line(frame(0))}Z" fill="#fff" stroke="none"/>`;
  let sky = "";
  for (let v = y + 12; v < H - 14; v += 5) {
    const e = v < top ? sqrt(max(0, (r - 9) ** 2 - (top - v) ** 2)) : r - 9,
      p = -e + rnd() * e * 0.9;
    if (e > 8) sky += `M${fix(cx + p)} ${fix(v)}H${fix(cx + e - rnd() * e * 0.5)}`;
  }
  o +=
    ink(sky, HAIR, "none", 'opacity=".4"') +
    ink(`M${x} ${H}h${w}`, HAIR) +
    sea(H, y + h + 10, x, x + w, "var(--line)", (t) => 0.75 - t * 0.3) +
    `<g class="far">${ship(x + w * 0.72, H + 1, 0.5)}</g></g>`;
  const bars =
    `M${cx} ${y + 6}V${y + h}M${x + 6} ${top}H${x + w - 6}M${x + 6} ${mix(top, y + h, 0.5)}H${x + w - 6}` +
    [225, 315]
      .map((a) => line([[cx, top], item(oval(cx, top, r - 7, r - 7, a, a, 1), 0)]))
      .join("");
  o += tube(bars, 3) + tube(line(frame(6)), 4) + ink(line(frame(0)), CUT);
  o +=
    box(x - 30, y + h, w + 60, 11) +
    ink(hatch(quad(x - 22, y + h + 11, w + 44, 7), 60, 3.2, 0.3), HAIR) +
    cat(x + w * 0.3, y + h + 1, 1.16);
  seatTail(x + w * 0.3, y + h + 1, 1.16);
  $("view").innerHTML = svg(260, 322, o);
}

export { drawWindow };
