import type { BoardName } from '../bench/boards';

/** Board drawings in a flat schematic style. Their coordinates match the test points of each board. The wide layout has the narrower board, so probe 1 hangs clear of it. */
export const PCB = { w: { tall: 566, wide: 540 }, h: 140 };

const words = (x: number, y: number, text: string, side = ''): string => `<text class="silk ${side}" x="${x}" y="${y}">${text}</text>`;
const wire = (d: string): string => `<path class="wire" d="${d}"/>`;
const symbol = (d: string): string => `<path class="symbol" d="${d}"/>`;
const block = (x: number, y: number, w: number, h: number, name: string): string => `<rect class="part" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>${words(x + w / 2, y + h / 2 + 4, name)}`;
const earth = (x: number, y: number): string => symbol(`M${x - 8} ${y}h16m-13 4h10m-7 4h4`);
/** Resistor centered on a point. */
const resistor = (x: number, y: number, name: string): string => `${symbol(`M${x - 21} ${y}l3.500-7 7 14 7-14 7 14 7-14 7 14 3.500-7`)}${words(x, y - 12, name, 'value')}`;
/** Parts that hang from a wire and end at ground. */
const capacitor = (x: number, y: number, name: string): string => `${wire(`M${x} ${y}v14m0 6v12`)}${symbol(`M${x - 9} ${y + 14}h18m-18 6h18`)}${earth(x, y + 32)}${words(x + 13, y + 38, name, 'left value')}`;
const hangingResistor = (x: number, y: number, name: string): string => `${wire(`M${x} ${y}v6`)}${symbol(`M${x} ${y + 6}l7 3-14 6 14 6-14 6 14 6-7 3v4`)}${earth(x, y + 40)}${words(x + 14, y + 26, name, 'left value')}`;
const inductor = (x: number, y: number, name: string): string => `${symbol(`M${x - 24} ${y}a8 8 0 0 1 16 0a8 8 0 0 1 16 0a8 8 0 0 1 16 0`)}${words(x, y - 14, name, 'value')}`;

/** A bridge rectifier, drawn as a box with one diode. */
const rectifier = (x: number, y: number): string => `<rect class="part" x="${x - 18}" y="${y - 18}" width="36" height="36" rx="3"/>${symbol(`M${x - 12} ${y}h6m12 0h6M${x - 6} ${y - 8}v16l12-8zM${x + 6} ${y - 8}v16`)}${words(x, y - 24, 'Rectifier', 'value')}`;

/** Where the push button sits on the Digital board. */
export const BUTTON = { x: 512, y: 100 };

export const ART: Record<BoardName, string> = {
  Filter: `${wire('M48 50H452')}${resistor(108, 50, '1.6 kΩ')}${capacitor(212, 50, '10 nF')}
    <path class="part" d="M252 28v44l40-22z"/>${words(266, 54, '2x')}
    ${resistor(373, 50, '1 MΩ')}${hangingResistor(452, 50, '1 MΩ')}`,
  Digital: `${wire('M80 34H150V58M80 28H240V58M80 22H330V58M80 16H420V58M466 58H512V84')}${block(18, 8, 62, 58, 'MCU')}${words(BUTTON.x, BUTTON.y + 33, 'Press')}`,
  Power: `${wire('M70 42H86M70 58H86M118 50H320M368 50H470')}${block(8, 32, 62, 36, 'AC adapter')}${words(39, 26, '10 V AC', 'value')}${rectifier(102, 50)}${capacitor(142, 50, '')}${words(105, 88, '2200 µF', 'value')}${block(216, 32, 58, 36, 'Switcher')}
    ${inductor(344, 50, '10 µH')}${capacitor(392, 50, '')}${block(470, 32, 42, 36, 'Load')}`,
  Mystery: `${wire('M127 36V58M222 36V58M317 36V58M412 36V58')}${block(93, 10, 354, 26, 'Mystery signals')}`,
};
