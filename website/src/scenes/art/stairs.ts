import { type Point, PI, cos, fix, item, mix, round, sin } from "../geometry";
import {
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
  shape,
  span,
  tube,
} from "./pen";

function stairs(x: number, y0: number, y1: number, r: number) {
  const n = round((y0 - y1) / 17.5),
    rise = (y0 - y1) / n,
    turn = PI / 6,
    k = 0.2,
    at = (q: number, a: number, y: number): Point => [x + q * sin(a), y + q * k * cos(a)];
  let back = "",
    front = "",
    far = "",
    near = "",
    farPosts = "",
    nearPosts = "";
  for (let i = 0; i < n; i++) {
    const a = i * turn + 0.5,
      b = a + turn * 1.12,
      y = y0 - (i + 1) * rise,
      rim = span(4, (t) => at(r, mix(a, b, t), y)),
      [rimX, rimY] = item(rim, 0);
    const top = [at(6, a, y), ...rim, at(6, b, y)],
      lip = [
        ...rim,
        ...span(4, (t): Point => {
          const p = at(r, mix(b, a, t), y);
          return [p[0], p[1] + 4.5];
        }),
      ],
      close = cos(a + turn / 2) > -0.05;
    const under: Point[] = [
      at(6, a, y),
      [rimX, rimY],
      [rimX, rimY + 4.5],
      [x + 6 * sin(a), at(6, a, y)[1] + 4.5],
    ];
    const tread =
      shape(under, close ? 1 : 0.8, SHADE) +
      shape(top, close ? 1 : 0.8, close ? PAPER : WASH) +
      shape(lip, close ? 1 : 0.8, SHADE) +
      ink(hatch(top, close ? 10 : 70, close ? 4.5 : 3, 0.4), 0.45);
    const p = at(r - 2, a + turn / 2, y),
      post = line([p, [p[0], p[1] - 48]]);
    if (close) {
      front += tread;
      nearPosts += post;
    } else {
      back += tread;
      farPosts += post;
    }
  }
  const rail = span(n * 6, (t) => {
    const a = t * n * turn + 0.5 + turn / 2;
    return { at: at(r - 2, a, y0 - t * (n - 1) * rise - rise - 48), near: cos(a) > -0.02 };
  }).filter((p) => p.at[1] > y1 - 46);
  let run: Point[] = [];
  rail.forEach((p, i) => {
    const next = rail[i + 1];
    run.push(p.at);
    if (next?.near === p.near) return;
    if (next) run.push(next.at);
    if (p.near) near += line(run);
    else far += line(run);
    run = [];
  });
  return (
    ink(farPosts, 0.6, "none", 'opacity=".7"') +
    tube(far, 1.4) +
    back +
    box(x - 4.5, y1, 9, y0 - y1) +
    ink(hatch(quad(x + 0.5, y1, 4, y0 - y1), 90, 1.7, 0.4), HAIR) +
    front +
    ink(nearPosts, 0.9) +
    tube(near, 2.2) +
    shape(oval(x, y0 - 1, 15, 4), MID, SHADE)
  );
}

const housing = (a: number, b: number, y: number) =>
  ink(span(round((b - a) / 11), (t) => `M${fix(mix(a, b, t))} ${y}v-40`).join(""), 0.7) +
  ink(`M${a} ${y}v-44M${b} ${y}v-44`, 2) +
  tube(`M${a} ${y - 42}H${b}`, 2);

export { housing, stairs };
