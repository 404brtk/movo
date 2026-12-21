import {
  CUT,
  HAIR,
  PAPER,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  line,
  oval,
  quad,
  rnd,
  seed,
  shape,
  span,
  tube,
} from "../art/pen";
import { sea, ship } from "../art/sea";
import type { RecordingId } from "../../demo/data";
import { type Point, fix, min, mix, svg } from "../geometry";

function drawStill(id: RecordingId) {
  seed(3);
  let o: string;
  if (id === "fog") {
    o =
      `<path d="M0 0h330v150H0z" fill="oklch(.93 .035 200)" stroke="none"/>` +
      ink(
        span(16, (t) =>
          span(5, () => {
            const x = rnd() * 330;
            return `M${fix(x)} ${fix(8 + t * 96)}h${fix(20 + rnd() * 70)}`;
          }).join(""),
        ).join(""),
        HAIR,
        "none",
        'opacity=".55"',
      );
    o +=
      shape(
        [
          [0, 150],
          [0, 118],
          [330, 112],
          [330, 150],
        ],
        1.4,
        WASH,
      ) +
      ink(
        hatch(
          [
            [0, 150],
            [0, 120],
            [330, 114],
            [330, 150],
          ],
          0,
          4,
          0.5,
        ),
        HAIR,
      );
    const up = bend(
        [
          [112, 66],
          [150, 62],
          [196, 50],
          [232, 22],
          [246, 8],
        ],
        6,
      ),
      low = bend(
        [
          [112, 82],
          [150, 86],
          [196, 98],
          [232, 126],
          [246, 140],
        ],
        6,
      );
    o +=
      box(66, 92, 60, 28, 1.6) +
      ink(hatch(quad(98, 93, 27, 26), 90, 2.6, 0.2), HAIR) +
      box(60, 58, 54, 34, 1.6, WASH) +
      ink(hatch(quad(60, 76, 54, 15), 0, 2.4, 0.3) + "M74 58v34M100 58v34", HAIR) +
      tube("M60 75H34V118", 7);
    o +=
      shape([...up, ...low.toReversed()], CUT) +
      shape(oval(246, 74, 15, 66), CUT, SHADE) +
      ink(line(oval(246, 74, 11, 54)) + line(oval(243, 74, 7, 34)), HAIR) +
      shape(oval(240, 74, 4, 15), 0, "var(--line)");
    o += ink(
      hatch(
        [
          [120, 78],
          [196, 84],
          [236, 116],
          [243, 136],
          [228, 122],
          [194, 97],
          [150, 86],
          [120, 82],
        ],
        8,
        2.4,
        0.3,
      ) +
        [140, 168, 196, 218]
          .map((x) => {
            const crest = up.find((p) => p[0] >= x);
            if (!crest) throw new Error(`No hill above ${x}`);
            const a = crest[1];
            return `M${x} ${fix(a)}q5 ${fix(74 - a)} 0 ${fix((74 - a) * 2)}`;
          })
          .join(""),
      HAIR,
    );
  } else if (id === "nadia") {
    o = box(0, 0, 330, 150, 0, "oklch(.93 .035 250)");
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 6; i++) {
        const x = 6 + i * 54,
          y = 6 + j * 29;
        o +=
          box(x, y, 50, 25, 0.9, PAPER) +
          box(x + 13, y + 5, 24, 8, 0.7, WASH) +
          ink(`M${x + 16} ${y + 9}h${fix(8 + rnd() * 9)}`, 0.8) +
          shape(oval(x + 25, y + 18, 2.6, 2.6, 0, 360, 10), 0.8, SHADE);
        if (rnd() < 0.5)
          o += ink(hatch(quad(x + 1, y + 1, 48, 23), 0, 4, 0.6), HAIR, "none", 'opacity=".5"');
      }
    o +=
      shape(
        [
          [168, 64],
          [218, 64],
          [228, 84],
          [158, 84],
        ],
        1.2,
        SHADE,
      ) +
      [0, 1, 2, 3, 4]
        .map((i) =>
          shape(
            [
              [170 - i, 66 + i * 3.4],
              [216 + i, 66 + i * 3.4],
              [217 + i, 57 + i * 3.4],
              [169 - i, 57 + i * 3.4],
            ],
            0.9,
          ),
        )
        .join("") +
      box(156, 84, 74, 32, 1.6) +
      box(176, 91, 34, 10, 0.9, WASH) +
      ink("M180 96h20", 0.9) +
      shape(oval(193, 108, 3.6, 3.6), 1, SHADE) +
      ink(
        hatch(
          [
            [150, 118],
            [236, 118],
            [228, 134],
            [158, 134],
          ],
          0,
          2.2,
          0.5,
        ),
        HAIR,
      );
  } else {
    o =
      `<path d="M0 0h330v62H0z" fill="oklch(.94 .03 285)" stroke="none"/><path d="M0 62h330v90H0z" fill="oklch(.87 .05 270)" stroke="none"/>` +
      ink("M0 62H330", 0.8) +
      sea(62, 152, 0, 330, "var(--line)", () => 0.4);
    const v: Point = [206, 58],
      edge = (x: number, t: number): Point => [mix(x, v[0] + (x - 165) * 0.04, t), mix(152, 62, t)];
    o += shape([edge(40, 0), edge(40, 1), edge(250, 1), edge(250, 0)], 1.8);
    for (let t = 0, g = 0.016; t < 1; t += g * (1.04 - t), g *= 1.13)
      o += ink(line([edge(40, min(1, t)), edge(250, min(1, t))]), HAIR);
    for (let i = 0, t = 0.04; i < 9; i++, t += (1 - t) * 0.28)
      for (const x of [40, 250]) {
        const [a, b] = edge(x, t),
          l = 64 * (1 - t) ** 1.1 + 4;
        o += tube(`M${fix(a)} ${fix(b)}v${fix(-l)}`, 4 * (1 - t) + 0.8);
      }
    for (const x of [40, 250])
      o += tube(
        line(
          span(12, (t): Point => {
            const [a, b] = edge(x, 0.04 + t * 0.94);
            return [a, b - 62 * (1 - 0.04 - t * 0.94) ** 1.1 - 3];
          }),
        ),
        1.8,
      );
    o +=
      shape(
        [
          [201, 62],
          [203, 30],
          [211, 30],
          [213, 62],
        ],
        1.2,
      ) +
      box(201, 25, 12, 5, 1) +
      box(203, 17, 8, 8, 1, "var(--highlight-strong)") +
      shape(
        [
          [202, 17],
          [207, 11],
          [212, 17],
        ],
        1,
      ) +
      ship(82, 63, 0.6);
  }
  return svg(330, 150, o, 'preserveAspectRatio="xMidYMid slice"');
}

export { drawStill };
