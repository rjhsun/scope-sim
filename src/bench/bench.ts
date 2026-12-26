import type { Ground, Probe } from '../circuit/probe';
import { padOf, pointAt } from './boards';
import type { BoardName, Point } from './boards';
import type { Generator } from './generator';

/** A probe and where its ends are. A null end touches nothing. */
export interface BenchProbe extends Probe {
  /** Whether a short spring replaces the long ground lead. */
  spring: boolean;
  tip: string | null;
  clip: string | null;
}

/** Everything on the bench, as plain data. The probes belong to CH1 to CH4 and EXT. */
export interface Bench {
  generator: Generator;
  board: BoardName;
  probes: BenchProbe[];
  /** The live point that a ground clip shorted. The board stays off until a reset. */
  shorted: string | null;
  /** How often the push button was pressed. */
  presses: number;
}

/** The first probe watches the generator. Every trimmer starts slightly wrong. */
export const startBench = (): Bench => ({
  generator: { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 },
  board: 'Filter',
  probes: [0.22, -0.18, 0.12, -0.25, 0.1].map((trim, i) => ({ ten: true, trim, spring: false, tip: i ? null : 'f-in', clip: i ? null : 'f-g1' })),
  shorted: null,
  presses: 0,
});

/** The point that the ground of a probe touches. A spring reaches only the pad beside its own tip. */
export const groundPoint = ({ spring, tip, clip }: BenchProbe): string | null => (spring ? padOf(tip) : clip);

/** The generator cable makes the generator and the filter board one place. */
const placeOf = (point: Point) => (point.place === 'Generator' ? 'Filter' : point.place);

/** What a tip touches. A board that shut down holds all of its points at ground. */
export function nodeAt({ board, shorted }: Bench, tip: string): Point['node'] {
  const point = pointAt(tip);
  const off = shorted !== null && (point.place === board || (board === 'Filter' && point.id === 'gen-out'));
  return off ? 'gnd' : point.node;
}

/** How current from a tip gets back to its board. */
export function groundOf(bench: Bench, index: number): Ground {
  const probe = bench.probes[index]!;
  if (probe.tip === null) return 'shared';
  const place = placeOf(pointAt(probe.tip));
  const touches = (each: BenchProbe) => {
    const id = groundPoint(each);
    if (id === null) return false;
    const point = pointAt(id);
    return point.node === 'gnd' && placeOf(point) === place;
  };
  if (touches(probe)) return probe.spring ? 'spring' : 'lead';
  // The scope and the generator connect to earth by themselves. Other boards need a clip.
  return place === 'Scope' || place === 'Filter' || bench.probes.some(touches) ? 'shared' : 'floating';
}
