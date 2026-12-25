import { item } from "../geometry";
import { HAIR, MID, WASH, bend, box, hatch, ink, place, quad, shape, tube } from "./pen";

const BOARD = 10,
  CORD = 2.2,
  LIFT = 34,
  STRAND = 4.6;

const bracket = (x: number, y: number, flip: 1 | -1) =>
  shape(
    place(
      bend(
        [
          [-5, 10],
          [-5, 36],
          [-2, 40],
          [2, 36],
          [6, 24],
          [26, 18],
          [30, 10],
        ],
        4,
      ),
      x,
      y,
      1,
      flip,
    ),
    MID,
    WASH,
  );

const plank = (w: number, y: number) =>
  box(0.5, y, w - 1, BOARD) +
  ink(
    hatch(quad(4, y + 1, w - 8, 8), 1, 2.8, 0.7) + hatch(quad(8, y + 11, w - 16, 5), 60, 3.4, 0.4),
    HAIR,
  ) +
  ink(`M1 ${y}h${w - 2}`, 1.6);

const cord = (d: string) => tube(d, CORD) + ink(d, CORD, "none", 'class="current"');

function wiring(top: number, centres: readonly number[]) {
  const behind = top - LIFT;
  return centres
    .slice(0, -1)
    .map((start, i) => {
      const low = top - CORD - i * STRAND,
        sag = behind + (low - behind) / 0.75,
        later = centres.slice(i + 1);
      return cord(
        `M${start} ${behind}` +
          later
            .map((to, k) => {
              const from = item(centres, i + k),
                lean = (to - from) * 0.24;
              return `C${from + lean} ${sag} ${to - lean} ${sag} ${to} ${behind}`;
            })
            .join(""),
      );
    })
    .join("");
}

const ledge = (w: number) => bracket(w * 0.07, 0, 1) + bracket(w * 0.93, 0, -1) + plank(w, 0);

export { bracket, ledge, plank, wiring };
