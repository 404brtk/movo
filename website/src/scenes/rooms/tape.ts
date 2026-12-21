import {
  CUT,
  HAIR,
  MID,
  SHADE,
  WASH,
  bend,
  box,
  hatch,
  ink,
  oval,
  quad,
  rod,
  seed,
  shape,
} from "../art/pen";
import { type Point, $, PI, cos, fix, sin, svg } from "../geometry";

const REELS = [
  { id: "reel1", x: 92 },
  { id: "reel2", x: 188 },
] as const;

function drawTape() {
  seed(12);
  let o =
    rod(34, 160, 28, 296, 11, [11, 11, 10, 7, 9, 7, 5]) +
    rod(246, 160, 252, 296, 11, [11, 11, 10, 7, 9, 7, 5]) +
    rod(66, 162, 62, 292, 7, [7, 7, 6, 5, 6, 5, 4]) +
    rod(214, 162, 218, 292, 7, [7, 7, 6, 5, 6, 5, 4]);
  o +=
    box(26, 160, 228, 18) +
    ink(
      hatch(quad(27, 161, 226, 6), 62, 3.2, 0.2) + hatch(quad(27, 163, 226, 14), 0, 4, 0.7),
      HAIR,
    ) +
    box(12, 152, 256, 8, CUT);
  o += ink(hatch(oval(140, 297, 128, 3), 0, 1.8, 0.6), HAIR);
  o +=
    shape(
      [
        [52, 146],
        [64, 146],
        [64, 152],
        [52, 152],
      ],
      MID,
      SHADE,
    ) +
    shape(
      [
        [216, 146],
        [228, 146],
        [228, 152],
        [216, 152],
      ],
      MID,
      SHADE,
    );
  o +=
    shape(
      [
        [40, 10],
        [44, 6],
        [236, 6],
        [240, 10],
        [240, 142],
        [236, 146],
        [44, 146],
        [40, 142],
      ],
      CUT,
      WASH,
    ) +
    shape(quad(48, 14, 184, 124), MID) +
    ink(
      hatch(quad(233, 12, 6, 130), 90, 1.8, 0.2) + hatch(quad(44, 139, 192, 6), 0, 1.6, 0.2),
      HAIR,
    );
  o +=
    ink("M62 78L108 103H172L218 78", 1.5) +
    shape(
      [
        [112, 94],
        [168, 94],
        [174, 116],
        [106, 116],
      ],
      MID,
      WASH,
    ) +
    ink("M124 95v20M140 95v20M156 95v20", HAIR) +
    [104, 176].map((x) => shape(oval(x, 102, 4, 4), MID)).join("");
  o +=
    box(116, 121, 48, 13, MID, "#fff") +
    ink("M120 131a22 22 0 0 1 40 0M140 133L150 125", HAIR) +
    [62, 82, 198, 218]
      .map(
        (x, i) =>
          shape(oval(x, 126, 6.5, 6.5), MID, i === 3 ? "var(--primary)" : WASH) +
          ink(`M${x} 126l3 -4.500`, 1.2),
      )
      .join("");
  for (const { id, x } of REELS) {
    const hole = (a: number) =>
      shape(
        bend(
          (
            [
              [8, -7],
              [22, -11],
              [27, 0],
              [22, 11],
              [8, 7],
              [11, 0],
              [8, -7],
            ] satisfies Point[]
          ).map(([u, v]): Point => {
            const c = cos(a),
              s = sin(a);
            return [x + u * c - v * s, 52 + u * s + v * c];
          }),
          4,
        ),
        0.9,
        WASH,
      );
    o += `<g id="${id}">${shape(oval(x, 52, 36, 36, 0, 360, 48), MID)}<circle class="pack" cx="${x}" cy="52" r="28" fill="var(--shade)" stroke-width=".8"/>${[0, (2 * PI) / 3, (4 * PI) / 3].map(hole).join("")}${shape(oval(x, 52, 6, 6), MID, SHADE) + ink(`M${x - 3} 52h6M${x} 49v6`, 1)}</g>`;
  }
  $("tape").innerHTML = svg(280, 300, o);
  reelElements = REELS.map(({ id, x }) => ({ el: $(id, SVGGElement), x }));
}

let wound = 0,
  reelElements: { el: SVGGElement; x: number }[] = [];

function windTape(dt: number) {
  if (!reelElements.length) return;
  wound += dt * 110;
  for (const { el, x } of reelElements)
    el.setAttribute("transform", `rotate(${fix(wound % 360)} ${x} 52)`);
}

export { windTape, drawTape };
