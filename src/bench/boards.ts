import type { Node } from './circuits';

export type BoardName = 'Filter' | 'Digital' | 'Power' | 'Mystery';
export const BOARD_NAMES: readonly BoardName[] = ['Filter', 'Digital', 'Power', 'Mystery'];

/** A place that a tip or a clip can touch. */
export interface Point {
  id: string;
  name: string;
  node: Node | 'gnd';
  place: BoardName | 'Scope' | 'Generator';
  /** A small ground pad, which only a ground spring can reach. */
  pad: boolean;
  /** Where it sits on its board, or on the page for a scope terminal. */
  at: readonly [x: number, y: number];
}

type Entry = Omit<Point, 'place' | 'pad'> & { pad?: true };
/** The last digit of the id is the number on the board. */
const ground = (id: string, x: number, y: number): Entry => ({ id, name: `GND ${id.at(-1)}`, node: 'gnd', at: [x, y] });
/** A test point comes with a small ground pad beside it. */
const point = (id: string, name: string, x: number, y: number, node: Node): Entry[] => [
  { id, name, node, at: [x, y] },
  { id: `${id}-pad`, name: 'GND pad', node: 'gnd', at: [x - 18, y - 15], pad: true },
];
const on = (place: Point['place'], entries: Entry[]): Point[] => entries.map((entry) => ({ pad: false, ...entry, place }));

export const BOARDS: Record<BoardName, readonly Point[]> = {
  Filter: on('Filter', [
    ...point('f-in', 'Input', 48, 50, 'input'), ...point('f-rc', 'RC out', 168, 50, 'rc'), ...point('f-buf', 'Buffer out', 330, 50, 'buffer'), ...point('f-div', 'Divider', 426, 50, 'divider'),
    ground('f-g1', 100, 104), ground('f-g2', 290, 104), ground('f-g3', 381, 104), ground('f-g4', 532, 40), ground('f-g5', 532, 104),
  ]),
  Digital: on('Digital', [
    ...point('d-clk', 'Clock', 150, 58, 'clock'), ...point('d-pwm', 'PWM', 240, 58, 'pwm'), ...point('d-data', 'Data', 330, 58, 'data'), ...point('d-flag', 'Ready', 420, 58, 'ready'), ...point('d-btn', 'Button', 474, 58, 'button'),
    ground('d-g1', 105, 104), ground('d-g2', 195, 104), ground('d-g3', 285, 104), ground('d-g4', 375, 104), ground('d-g5', 447, 104),
  ]),
  Power: on('Power', [
    ...point('p-rect', 'Rectifier', 118, 50, 'rectifier'), ...point('p-sw', 'Switch', 262, 50, 'switch'), ...point('p-rail', '5 V rail', 418, 50, 'rail'),
    ground('p-g1', 78, 104), ground('p-g2', 200, 104), ground('p-g3', 312, 104), ground('p-g4', 454, 104), ground('p-g5', 540, 50),
  ]),
  Mystery: on('Mystery', [
    ...point('m-a', 'A', 140, 58, 'mysteryA'), ...point('m-b', 'B', 235, 58, 'mysteryB'), ...point('m-c', 'C', 330, 58, 'mysteryC'), ...point('m-d', 'D', 425, 58, 'mysteryD'),
    ground('m-g1', 92, 104), ground('m-g2', 187, 104), ground('m-g3', 282, 104), ground('m-g4', 377, 104), ground('m-g5', 472, 104),
  ]),
};

/** Terminals that stay in reach whichever board is out. */
export const TERMINALS: readonly Point[] = [
  ...on('Scope', [{ id: 'comp', name: '1 kHz', node: 'comp', at: [505, 424] }, { id: 'comp-gnd', name: 'GND', node: 'gnd', at: [454, 424] }]),
  ...on('Generator', [{ id: 'gen-out', name: 'Output', node: 'input', at: [0, 0] }, { id: 'gen-sync', name: 'Sync', node: 'sync', at: [1, 0] }, { id: 'gen-gnd', name: 'GND', node: 'gnd', at: [2, 0] }]),
];

const POINTS = new Map([...Object.values(BOARDS).flat(), ...TERMINALS].map((each) => [each.id, each]));

export function pointAt(id: string): Point {
  const found = POINTS.get(id);
  if (!found) throw new Error(`There is no point ${id}.`);
  return found;
}

/** The pad that a ground spring reaches from a test point, or null. */
export const padOf = (tip: string | null): string | null => (tip !== null && POINTS.has(`${tip}-pad`) ? `${tip}-pad` : null);
