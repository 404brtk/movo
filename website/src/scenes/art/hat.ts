import { type Point, PI, cos, fix, mix, sin } from "../geometry";
import {
  CUT,
  HAIR,
  MID,
  PAPER,
  SHADE,
  bend,
  ink,
  line,
  mirror,
  rnd,
  shape,
  span,
  tube,
} from "./pen";

const BRIM = 43,
  SAG = 8,
  CUFF_TOP = 84,
  CUFF_FOOT = 102;

const hem = (y: number, radius = BRIM) =>
  span(20, (t): Point => {
    const a = PI * (1 - t);
    return [radius * cos(a), y + SAG * sin(a)];
  });

function flap(side: readonly Point[]) {
  return (
    shape(side, CUT, SHADE) +
    ink(line(side.slice(2, -2).map(([x, y]): Point => [x * 0.95, y - 4])), 0.9)
  );
}

function string(points: readonly Point[]) {
  const [x, y] = points.at(-1) ?? [0, 0];
  return (
    tube(line(points), 2) +
    ink(
      span(
        4,
        (t) => `M${fix(x)} ${fix(y)}l${fix(mix(-4, 4, t))} ${fix(9 - (t - 0.5) ** 2 * 8)}`,
      ).join(""),
      1.3,
    )
  );
}

function pompom(x: number, y: number) {
  const tuft = span(44, (t): Point => {
    const a = t * 2 * PI,
      reach = 11 + rnd() * 3;
    return [x + reach * cos(a), y + reach * sin(a) * 0.94];
  });
  return (
    shape(tuft, MID, "var(--primary)") +
    ink(
      span(16, (t) => {
        const a = t * 2 * PI + rnd() * 0.3,
          from = 3 + rnd() * 3;
        return line([
          [x + from * cos(a), y + from * sin(a)],
          [x + 10 * cos(a), y + 10 * sin(a)],
        ]);
      }).join(""),
      0.9,
      "none",
      'stroke="#fff"',
    )
  );
}

function hat() {
  const crown = bend(
      [
        [-41, 92],
        [-42, 66],
        [-34, 40],
        [-17, 24],
        [3, 20],
        [22, 26],
        [36, 42],
        [42, 66],
        [41, 92],
      ],
      7,
    ),
    outer: Point[] = bend(
      [
        [43, 98],
        [44, 116],
        [36, 130],
        [27, 122],
        [22, 104],
      ],
      6,
    );
  const stitches = span(8, (row) => {
    const y = mix(30, 86, row);
    return span(18, (column) => {
      const x = 42 * sin(mix(-PI / 2, PI / 2, column)),
        drop = SAG * cos(mix(-PI / 2, PI / 2, column)) * 0.8;
      return `M${fix(x - 1.7)} ${fix(y + drop - 2)}l1.7 3l1.7 -3`;
    }).join("");
  }).join("");
  const zigzag = span(18, (t, i): Point => {
    const a = mix(-PI / 2, PI / 2, t);
    return [42 * sin(a), 62 + SAG * cos(a) * 0.8 + (i % 2 ? -4.5 : 4.5)];
  });
  const cuff = [...hem(CUFF_TOP), ...hem(CUFF_FOOT, BRIM + 1).toReversed()];
  return (
    shape([...hem(CUFF_FOOT - 4, 27), ...hem(CUFF_FOOT + 3, 24).toReversed()], HAIR, SHADE) +
    `<g class="flap">${
      string(
        bend([
          [36, 128],
          [40, 142],
          [36, 156],
        ]),
      ) + flap(outer)
    }</g><g class="flap">${
      string(
        bend([
          [-36, 128],
          [-39, 140],
          [-35, 151],
        ]),
      ) + flap(mirror(outer))
    }</g>` +
    shape(crown, CUT, SHADE) +
    `<clipPath id="crown"><path d="${line(crown)}Z"/></clipPath><g clip-path="url(#crown)">${
      ink(stitches, HAIR) +
      ink(line(zigzag), 6.5, "none", 'stroke="#fff" stroke-linejoin="miter"') +
      ink(line(zigzag), 2.4, "none", 'stroke="var(--primary)" stroke-linejoin="miter"')
    }</g>` +
    shape(cuff, CUT, PAPER) +
    ink(
      span(20, (t) => {
        const a = mix(-PI / 2, PI / 2, t),
          x = BRIM * sin(a),
          y = SAG * cos(a);
        return `M${fix(x)} ${fix(CUFF_TOP + y + 1.5)}q${fix(x * 0.03)} 8 0 ${CUFF_FOOT - CUFF_TOP - 3}`;
      }).join(""),
      0.9,
    ) +
    `<g class="pompom">${pompom(3, 14)}</g>`
  );
}

export { hat };
