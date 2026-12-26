// Board drawings and test points, in a flat schematic style.
'use strict';

/** The page has a tall layout and a wide one. The scope looks the same in both. */
const LAYOUTS = {
  tall: { w: 1008, h: 748, pcb: [438, 604], gen: [[274, 714], [335, 714], [396, 714]] },
  wide: { w: 1264, h: 648, pcb: [4, 500], gen: [[1060, 612], [1139, 612], [1218, 612]] },
};
const PCB = { x: 0, y: 0, w: 566, h: 140 };
const at = (x, y) => [PCB.x + x, PCB.y + y];

/** Points hold their place on the board. The layout turns it into a place on the page. */
const ground = (id, x, y) => ({ id, name: 'GND', at: [x, y], node: 'gnd', ground: true });
/** A test point comes with a small ground pad that a ground spring can reach. */
const point = (id, name, x, y, node) => [
  { id, name, at: [x, y], node },
  { id: `${id}-pad`, name: 'GND pad', at: [x - 18, y - 15], node: 'gnd', ground: true, pad: true, by: id },
];

const FIXED = [
  { id: 'comp', name: '1 kHz', x: 454, y: 424, node: 'comp', place: 'Scope', off: true },
  { id: 'comp-gnd', name: 'GND', x: 505, y: 424, node: 'gnd', ground: true, place: 'Scope', off: true },
  { id: 'gen-out', name: 'Output', node: 'genOut', place: 'Generator', off: true },
  { id: 'gen-sync', name: 'Sync', node: 'genSync', place: 'Generator', off: true },
  { id: 'gen-gnd', name: 'GND', node: 'gnd', ground: true, place: 'Generator', off: true },
];

// ---------------------------------------------------------------- Symbols

const words = (x, y, text, side = '') => `<text class="silk ${side}" x="${x}" y="${y}">${text}</text>`;
const wire = (d) => `<path class="wire" d="${d}"/>`;
const symbol = (d) => `<path class="symbol" d="${d}"/>`;
const block = (x, y, w, h, name) => `<rect class="part" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>${words(x + w / 2, y + h / 2 + 4, name)}`;
const earth = (x, y) => symbol(`M${x - 8} ${y}h16m-13 4h10m-7 4h4`);
/** Resistor centered on a point. */
const resistor = (x, y, name) => `${symbol(`M${x - 21} ${y}l3.500-7 7 14 7-14 7 14 7-14 7 14 3.500-7`)}${words(x, y - 12, name)}`;
/** Parts that hang from a wire and end at ground. */
const capacitor = (x, y, name) => `${wire(`M${x} ${y}v14m0 6v12`)}${symbol(`M${x - 9} ${y + 14}h18m-18 6h18`)}${earth(x, y + 32)}${words(x + 13, y + 38, name, 'left')}`;
const hangingResistor = (x, y, name) => `${wire(`M${x} ${y}v6`)}${symbol(`M${x} ${y + 6}l7 3-14 6 14 6-14 6 14 6-7 3v4`)}${earth(x, y + 40)}${words(x + 14, y + 26, name, 'left')}`;
const inductor = (x, y, name) => `${symbol(`M${x - 24} ${y}a8 8 0 0 1 16 0a8 8 0 0 1 16 0a8 8 0 0 1 16 0`)}${words(x, y - 14, name)}`;

const boardFrame = () => `<rect class="pcb" width="${PCB.w}" height="${PCB.h}" rx="7"/>`;

// ---------------------------------------------------------------- Boards

const BOARDS = {
  Filter: {
    art: `${wire('M0 50H462')}${words(6, 66, 'Gen', 'left')}${resistor(108, 50, '1.6 kΩ')}${capacitor(212, 50, '10 nF')}
      <path class="part" d="M252 28v44l40-22z"/>${words(266, 54, '2x')}
      ${resistor(381, 50, '1 MΩ')}${hangingResistor(462, 50, '1 MΩ')}`,
    points: [...point('f-in', 'Input', 48, 50, 'genOut'), ...point('f-rc', 'RC out', 168, 50, 'rc'), ...point('f-buf', 'Buffer out', 330, 50, 'buffer'), ...point('f-div', 'Divider', 426, 50, 'divider'),
      ground('f-g1', 100, 104), ground('f-g2', 290, 104), ground('f-g3', 381, 104), ground('f-g4', 532, 40), ground('f-g5', 532, 104)],
  },
  Digital: {
    art: `${wire('M80 34H150V58M80 28H240V58M80 22H330V58M80 16H420V58M474 58H506')}${block(18, 8, 62, 58, 'MCU')}`,
    points: [...point('d-clk', 'Clock', 150, 58, 'clock'), ...point('d-pwm', 'PWM', 240, 58, 'pwm'), ...point('d-data', 'Data', 330, 58, 'data'), ...point('d-flag', 'Ready', 420, 58, 'flag'), ...point('d-btn', 'Button', 474, 58, 'button'),
      ground('d-g1', 105, 104), ground('d-g2', 195, 104), ground('d-g3', 285, 104), ground('d-g4', 375, 104), ground('d-g5', 447, 104)],
  },
  Power: {
    art: `${wire('M60 50H290M338 50H484')}${block(16, 32, 48, 36, 'AC in')}${block(170, 32, 62, 36, 'Switcher')}
      ${inductor(314, 50, '10 µH')}${capacitor(364, 50, '')}${block(474, 32, 40, 36, 'Load')}`,
    points: [...point('p-rect', 'Rectifier', 118, 50, 'rect'), ...point('p-sw', 'Switch', 262, 50, 'sw'), ...point('p-rail', '5 V rail', 418, 50, 'rail'),
      ground('p-g1', 78, 104), ground('p-g2', 200, 104), ground('p-g3', 312, 104), ground('p-g4', 454, 104), ground('p-g5', 540, 50)],
  },
  Mystery: {
    art: `${wire('M140 36V58M235 36V58M330 36V58M425 36V58')}${block(106, 10, 354, 26, 'What comes out?')}`,
    points: [...point('m-a', 'A', 140, 58, 'mysteryA'), ...point('m-b', 'B', 235, 58, 'mysteryB'), ...point('m-c', 'C', 330, 58, 'mysteryC'), ...point('m-d', 'D', 425, 58, 'mysteryD'),
      ground('m-g1', 187, 104), ground('m-g2', 282, 104), ground('m-g3', 377, 104), ground('m-g4', 472, 104), ground('m-g5', 92, 104)],
  },
};

/** Move the board and the generator terminals to their places in a layout. */
function placePoints(layout) {
  [PCB.x, PCB.y] = layout.pcb;
  for (const { points } of Object.values(BOARDS)) for (const p of points) [p.x, p.y] = at(...p.at);
  FIXED.filter((p) => p.place === 'Generator').forEach((p, i) => { [p.x, p.y] = layout.gen[i]; });
}
