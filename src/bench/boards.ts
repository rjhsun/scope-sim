import type { Node } from './circuits';

/** Probe is a drawing of the probe circuit. It takes the place of a board and has no points. */
export type BoardName = 'Filter' | 'Digital' | 'Power' | 'Mystery' | 'Probe';
export const BOARD_NAMES: readonly BoardName[] = ['Filter', 'Digital', 'Power', 'Mystery', 'Probe'];

/** A place that a tip or a clip can touch. */
export interface Point {
  id: string;
  name: string;
  node: Node | 'gnd';
  place: BoardName | 'Scope' | 'Generator';
  /** Where it sits on its board, or on the page for a scope terminal. */
  at: readonly [x: number, y: number];
}

type Entry = Omit<Point, 'place'>;
/** The last digit of the id is the number on the board. */
const ground = (id: string, x: number, y: number): Entry => ({ id, name: `GND ${id.at(-1)}`, node: 'gnd', at: [x, y] });
const point = (id: string, name: string, x: number, y: number, node: Node): Entry => ({ id, name, node, at: [x, y] });
const on = (place: Point['place'], entries: Entry[]): Point[] => entries.map((entry) => ({ ...entry, place }));

export const BOARDS: Record<BoardName, readonly Point[]> = {
  Filter: on('Filter', [
    point('f-in', 'Input', 48, 50, 'input'), point('f-rc', 'RC out', 168, 50, 'rc'), point('f-buf', 'Buffer out', 330, 50, 'buffer'), point('f-div', 'Divider', 416, 50, 'divider'),
    ground('f-g1', 48, 104), ground('f-g2', 168, 104), ground('f-g3', 330, 104), ground('f-g4', 512, 34), ground('f-g5', 512, 104),
  ]),
  Digital: on('Digital', [
    point('d-clk', 'Clock', 150, 58, 'clock'), point('d-pwm', 'PWM', 240, 58, 'pwm'), point('d-data', 'Data', 330, 58, 'data'), point('d-flag', 'Ready', 420, 58, 'ready'), point('d-btn', 'Button', 466, 58, 'button'),
    ground('d-g1', 105, 104), ground('d-g2', 195, 104), ground('d-g3', 285, 104), ground('d-g4', 375, 104), ground('d-g5', 447, 104),
  ]),
  Power: on('Power', [
    point('p-rect', '12 V DC', 184, 50, 'rectifier'), point('p-sw', 'Switch', 300, 50, 'switch'), point('p-rail', '5 V rail', 434, 50, 'rail'),
    ground('p-g1', 102, 104), ground('p-g2', 184, 104), ground('p-g3', 300, 104), ground('p-g4', 434, 104), ground('p-g5', 512, 104),
  ]),
  Mystery: on('Mystery', [
    point('m-a', 'A', 127, 58, 'mysteryA'), point('m-b', 'B', 222, 58, 'mysteryB'), point('m-c', 'C', 317, 58, 'mysteryC'), point('m-d', 'D', 412, 58, 'mysteryD'),
    ground('m-g1', 79, 104), ground('m-g2', 174, 104), ground('m-g3', 269, 104), ground('m-g4', 364, 104), ground('m-g5', 459, 104),
  ]),
  Probe: [],
};

/** Terminals that stay in reach whichever board is out. */
export const TERMINALS: readonly Point[] = [
  ...on('Scope', [{ id: 'comp', name: 'square wave', node: 'comp', at: [572, 442] }, { id: 'comp-gnd', name: 'GND', node: 'gnd', at: [513, 442] }]),
  ...on('Generator', [{ id: 'gen-out', name: 'Output', node: 'input', at: [0, 0] }, { id: 'gen-sync', name: 'Sync', node: 'sync', at: [1, 0] }, { id: 'gen-gnd', name: 'GND', node: 'gnd', at: [2, 0] }]),
];

const POINTS = new Map([...Object.values(BOARDS).flat(), ...TERMINALS].map((each) => [each.id, each]));

export function pointAt(id: string): Point {
  const found = POINTS.get(id);
  if (!found) throw new Error(`There is no point ${id}.`);
  return found;
}
