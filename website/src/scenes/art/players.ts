import { hat } from "./hat";
import { type Point, PI, abs, cos, fix, mix, sin } from "../geometry";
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
  oval,
  quad,
  rod,
  sample,
  shape,
  span,
  spin,
  tube,
} from "./pen";
import { sea, ship } from "./sea";

const FLOOR = 208;

const shadow = (x: number, half: number) =>
  ink(hatch(oval(x + 8, FLOOR + 1, half, 3), 0, 1.6, 0.6), HAIR);

const arcs = (x: number, y: number, facing: number, first: number) =>
  `<g class="sound">${[0, 1, 2]
    .map((i) =>
      ink(
        line(oval(x, y, first + i * 11, first + i * 11, facing - 38, facing + 38, 12)),
        1.8,
        "none",
        `style="--i:${i}"`,
      ),
    )
    .join("")}</g>`;

function gramophone() {
  const mouth: Point = [84, 66],
    throat: Point = [101, 76],
    tilt = -0.34;
  const rim = (rx: number, ry: number) =>
    spin(
      span(72, (t): Point => {
        const a = t * 2 * PI,
          petal = 1 + 0.035 * cos(a * 10);
        return [rx * petal * cos(a), ry * petal * sin(a)];
      }),
      tilt,
      ...mouth,
    );
  const horn = bend(
    [
      [92, 26],
      [120, 44],
      [140, 72],
      [160, 98],
      [172, 124],
      [173, 146],
      [185, 146],
      [184, 118],
      [174, 96],
      [158, 92],
      [130, 104],
      [104, 116],
    ],
    6,
  );
  let o = shadow(120, 78);
  o +=
    box(60, 200, 120, 8, CUT, SHADE) +
    box(66, 160, 108, 40, CUT) +
    box(56, 151, 128, 9, CUT, WASH) +
    ink(
      hatch(quad(66, 161, 108, 7), 62, 3, 0.2) +
        hatch(quad(66, 163, 108, 36), 0, 4.6, 0.65) +
        hatch(quad(152, 161, 22, 38), 90, 2.4, 0.3),
      HAIR,
    ) +
    box(84, 172, 72, 18) +
    ink(hatch(quad(88, 175, 64, 12), 45, 4, 0.1), HAIR);
  o +=
    tube("M174 180H196V166", 2.6) +
    shape(oval(196, 162, 4.6, 6), MID, SHADE) +
    shape(oval(174, 180, 4, 4), MID, WASH);
  o +=
    shape(oval(112, 147, 50, 6.5), MID, SHADE) +
    shape(oval(112, 145, 48, 6)) +
    ink([40, 32, 24].map((r) => line(oval(112, 145, r, r * 0.125))).join(""), HAIR) +
    ink(line(oval(112, 145, 36, 4.5, 0, 360, 36)), 1.4, "none", 'class="orbit" pathLength="100"') +
    shape(oval(112, 145, 13, 1.8), HAIR, "var(--primary)") +
    ink("M112 145v-5", 1.6);
  o +=
    tube("M178 150V142Q176 132 160 134L134 140", 3.4) +
    box(126, 136, 10, 8, MID, SHADE) +
    box(170, 142, 17, 10, MID, SHADE);
  o +=
    shape(horn, CUT, WASH) +
    ink(
      hatch(
        [
          [128, 104],
          [158, 92],
          [174, 100],
          [184, 126],
          [184, 144],
          [177, 144],
          [168, 116],
          [152, 100],
        ],
        52,
        2.6,
        0.2,
      ) + "M172 128q6 -4 12 -2M166 111q6 -7 14 -6",
      HAIR,
    );
  o += shape(rim(39, 57), CUT) + ink(line(rim(35.5, 53)), HAIR);
  const folds = span(9, (t) => {
    const a = t * 2 * PI + 0.31,
      [from, to] = [
        spin([[36 * cos(a), 54 * sin(a)]], tilt, ...mouth),
        spin([[7 * cos(a), 11 * sin(a)]], tilt, ...throat),
      ].map((ends) => ends[0]);
    if (!from || !to) throw new Error("A horn fold has no ends");
    return line(bend([from, [mix(from[0], to[0], 0.55) + 3, mix(from[1], to[1], 0.5) - 3], to], 6));
  }).join("");
  o +=
    ink(folds, 0.9) +
    ink(hatch(spin(oval(0, 0, 25, 38, -70, 100), tilt, 92, 71), -58, 3.4, 0.45), HAIR) +
    shape(spin(oval(0, 0, 8, 12), tilt, ...throat), MID, "var(--line)");
  return o + arcs(72, 22, 246, 14);
}

const cushion = (x: number, y: number, rx: number, ry: number, roundness: number) => {
  const bulge = (v: number) => Math.sign(v) * abs(v) ** roundness;
  return span(72, (t): Point => {
    const a = t * 2 * PI;
    return [x + rx * bulge(cos(a)), y + ry * bulge(sin(a))];
  });
};

function television() {
  const screen = (inset: number) => cushion(100, 128, 43 - inset, 39 - inset, 0.42);
  let o = shadow(120, 76);
  o +=
    tube("M116 66L88 16", 1.8) +
    tube("M122 66L160 24", 1.8) +
    shape(oval(88, 14, 3.4, 3.4), MID, "var(--primary)") +
    shape(oval(160, 22, 3.4, 3.4), MID, "var(--primary)") +
    shape(oval(119, 66, 17, 9, 180, 360), MID, SHADE) +
    rod(66, 184, 58, FLOOR, 8, [8, 7, 4]) +
    rod(174, 184, 182, FLOOR, 8, [8, 7, 4]);
  o +=
    shape(cushion(120, 128, 75, 62, 0.13), CUT, WASH) +
    box(51, 72, 138, 112) +
    ink(
      hatch(quad(51, 73, 138, 6), 62, 3, 0.2) +
        hatch(quad(51, 74, 138, 109), 0, 5, 0.75) +
        hatch(quad(189, 72, 6, 112), 90, 1.8, 0.2) +
        hatch(quad(54, 185, 132, 5), 0, 1.6, 0.2),
      HAIR,
    );
  o +=
    shape(screen(0), CUT, SHADE) +
    shape(screen(5)) +
    `<clipPath id="tv-glass"><path d="${line(screen(5))}Z"/></clipPath><g clip-path="url(#tv-glass)">${
      ink("M56 128H146", HAIR) +
      sea(129, 176, 56, 146, "var(--line)", (t) => 0.8 - t * 0.3) +
      `<g class="far">${ship(108, 131, 0.62)}</g>` +
      ink("M70 108L86 94M71 116L98 94", HAIR)
    }</g>`;
  o +=
    box(148, 82, 36, 92) +
    shape(oval(166, 99, 11, 11), MID, WASH) +
    ink("M166 99l5 -8", 2) +
    ink(
      span(8, (t) => {
        const a = (mix(-220, 40, t) * PI) / 180;
        return line([
          [166 + 13 * cos(a), 99 + 13 * sin(a)],
          [166 + 15 * cos(a), 99 + 15 * sin(a)],
        ]);
      }).join(""),
      HAIR,
    ) +
    shape(oval(158, 124, 5, 5), MID, "var(--primary)") +
    shape(oval(174, 124, 5, 5), MID, WASH) +
    ink(span(6, (t) => `M154 ${fix(138 + t * 30)}h24`).join(""), 1.4);
  return o + arcs(190, 74, -45, 14);
}

const woofer = (y: number, r: number) =>
  shape(oval(120, y, r, r, 0, 360, 60), CUT, WASH) +
  span(7, (t) => {
    const a = (t * 7 + 0.5) * (PI / 4);
    return shape(
      oval(120 + (r - 3.6) * cos(a), y + (r - 3.6) * sin(a), 1.5, 1.5, 0, 360, 10),
      HAIR,
      "var(--line)",
    );
  }).join("") +
  shape(oval(120, y, r - 7, r - 7, 0, 360, 56), MID, SHADE) +
  `<g class="cone">${
    shape(oval(120, y, r - 12, r - 12, 0, 360, 52), MID) +
    ink(
      span(39, (t, i) => {
        const a = t * 39 * (PI / 20),
          from = i % 2 ? 0.44 : 0.56;
        return line([
          [120 + r * from * cos(a), y + r * from * sin(a)],
          [120 + (r - 14) * cos(a), y + (r - 14) * sin(a)],
        ]);
      }).join("") + line(oval(120, y, r * 0.4, r * 0.4, 0, 360, 32)),
      HAIR,
    ) +
    shape(oval(120, y, r * 0.31, r * 0.31, 0, 360, 28), MID, "var(--primary)") +
    ink(line(oval(120, y, r * 0.2, r * 0.2, 195, 265, 8)), 1.8, "none", 'stroke="#fff"')
  }</g>`;

const tweeter = (y: number) =>
  shape(oval(120, y, 22, 22, 0, 360, 44), CUT, WASH) +
  shape(oval(120, y, 16.5, 16.5, 0, 360, 40), MID) +
  ink([13.4, 10.4].map((r) => line(oval(120, y, r, r))).join(""), HAIR) +
  `<g class="cone">${
    shape(oval(120, y, 6.6, 6.6, 0, 360, 24), MID, "var(--primary)") +
    ink(line(oval(120, y, 4, 4, 195, 265, 6)), 1.4, "none", 'stroke="#fff"')
  }</g>`;

const screw = (x: number, y: number) =>
  shape(oval(x, y, 2.8, 2.8, 0, 360, 14), HAIR, WASH) + ink(`M${x - 1.6} ${y + 1.2}l3.2 -2.4`, 0.8);

function speaker() {
  let o = shadow(120, 66);
  o +=
    box(72, 201, 18, 7, MID, SHADE) +
    box(150, 201, 18, 7, MID, SHADE) +
    box(60, 6, 120, 195, CUT, WASH) +
    box(68, 15, 104, 178) +
    ink(
      hatch(quad(61, 7, 118, 7), 62, 3, 0.2) +
        hatch(quad(173, 15, 6, 178), 90, 1.8, 0.2) +
        hatch(quad(61, 15, 6, 178), 90, 2.6, 0.5) +
        hatch(quad(62, 194, 116, 6), 0, 2.8, 0.5),
      HAIR,
    ) +
    tweeter(43) +
    woofer(128, 48) +
    screw(76, 23) +
    screw(164, 23) +
    screw(76, 185) +
    screw(164, 185);
  return o + arcs(174, 6, -62, 14) + arcs(66, 6, 242, 14);
}

const cup = (x: number, d: number) =>
  shape(
    bend(
      [
        [x - d * 20, 92],
        [x - d * 25, 106],
        [x - d * 22, 118],
        [x, 121],
        [x + d * 20, 116],
        [x + d * 21, 100],
        [x + d * 14, 88],
      ],
      5,
    ),
    CUT,
    SHADE,
  ) + ink(line(oval(x, 113, 21, 4, 10, 170, 14)), HAIR);

function telephone() {
  const body = bend(
    [
      [76, 118],
      [66, 150],
      [48, 178],
      [44, 200],
      [120, 203],
      [196, 200],
      [192, 178],
      [174, 150],
      [164, 118],
    ],
    7,
  );
  const slack = sample(
      bend(
        [
          [56, 108],
          [47, 130],
          [32, 148],
          [31, 170],
          [56, 190],
        ],
        18,
      ),
      1.5,
    ),
    curls = slack.map(([x, y], i): Point => [x + 4.4 * cos(i * 1.2), y + 4.4 * sin(i * 1.2)]);
  let o = shadow(120, 84);
  o +=
    ink(line(bend(curls, 4)), 1.5) +
    shape(body, CUT, WASH) +
    ink(
      hatch(
        [
          [166, 126],
          [176, 152],
          [194, 180],
          [196, 199],
          [172, 201],
          [170, 176],
          [158, 146],
        ],
        58,
        2.8,
        0.3,
      ),
      HAIR,
    ) +
    shape(quad(50, 199, 140, 9), MID, SHADE) +
    [84, 142]
      .map((x) =>
        shape(
          [
            [x, 92],
            [x + 4, 92],
            [x + 5, 101],
            [x + 9, 101],
            [x + 10, 92],
            [x + 14, 92],
            [x + 12, 122],
            [x + 2, 122],
          ],
          MID,
          SHADE,
        ),
      )
      .join("") +
    box(112, 106, 16, 13, MID, WASH) +
    ink("M115 110h10M115 113h10M115 116h10", HAIR);
  o +=
    shape(oval(120, 160, 37, 34, 0, 360, 44), CUT) +
    shape(oval(120, 160, 31.5, 28.5, 0, 360, 40), HAIR, SHADE) +
    span(9, (t) => {
      const a = (mix(-58, 236, t) * PI) / 180;
      return shape(
        oval(120 + 23 * cos(a), 160 + 21 * sin(a), 4.7, 4.4, 0, 360, 14),
        MID,
        t === 0 ? "var(--primary)" : PAPER,
      );
    }).join("") +
    shape(oval(120, 160, 11, 10.4, 0, 360, 22), MID, WASH) +
    ink(line(oval(120, 160, 7.4, 7, 0, 360, 20)), HAIR) +
    ink("M148 176l9 5", 2.4);
  o +=
    '<g class="handset">' +
    shape(
      bend(
        [
          [50, 96],
          [58, 80],
          [84, 72],
          [120, 70],
          [156, 72],
          [182, 80],
          [190, 96],
          [178, 98],
          [160, 90],
          [120, 88],
          [80, 90],
          [62, 98],
        ],
        6,
      ),
      CUT,
      WASH,
    ) +
    ink("M66 84Q92 76 124 76", 1.4, "none", 'stroke="#fff"') +
    ink(hatch(quad(92, 82, 74, 7), 0, 1.9, 0.5), HAIR) +
    cup(60, 1) +
    cup(180, -1) +
    "</g>";
  return o + arcs(178, 74, -58, 16) + arcs(62, 74, 238, 16);
}

function microphone() {
  const head = cushion(120, 78, 30, 45, 0.62);
  let o = shadow(120, 48);
  o +=
    shape(oval(120, 200, 45, 8.5, 0, 360, 40), CUT, SHADE) +
    shape(oval(120, 196, 45, 8.5, 0, 360, 40), CUT) +
    ink(line(oval(120, 196, 33, 5.6, 0, 360, 34)), HAIR) +
    box(116.5, 134, 7, 60, MID, WASH) +
    ink(hatch(quad(120.5, 136, 3, 56), 90, 1.4, 0.2), HAIR) +
    box(113, 176, 14, 8, MID, SHADE) +
    shape(oval(120, 193, 11, 3.4), MID, SHADE) +
    tube("M84 82Q82 134 120 136Q158 134 156 82", 4) +
    shape(oval(84, 80, 5, 5), MID, "var(--primary)") +
    shape(oval(156, 80, 5, 5), MID, "var(--primary)");
  o +=
    shape(head, CUT) +
    `<clipPath id="mic-head"><path d="${line(head)}Z"/></clipPath><g clip-path="url(#mic-head)">${
      ink(span(13, (_, i) => `M${93 + i * 4.2} 30V126`).join(""), 0.9) +
      ink(hatch(quad(134, 30, 18, 96), 90, 2, 0.15), HAIR) +
      box(88, 72, 64, 13, MID, WASH)
    }</g>` +
    ink(line(head) + "Z", CUT) +
    `<circle class="lamp" cx="120" cy="78.5" r="3.6" stroke-width="${MID}"/>`;
  o += `<g class="hat"><g transform="translate(120 0)">${hat()}</g></g>`;
  return o + arcs(142, 46, -52, 16) + arcs(98, 46, 232, 16);
}

export { gramophone, microphone, speaker, telephone, television };
