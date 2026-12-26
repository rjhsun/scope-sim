import type { Ground, Probe } from '../circuit/probe';
import { pointAt } from './boards';
import type { BoardName, Point } from './boards';
import { CIRCUITS } from './circuits';
import type { Generator } from './generator';
import { USUAL } from './mystery';
import type { Mystery } from './mystery';
import type { Unknowns } from './unknowns';

/** A probe and where its ends are. A null end touches nothing. */
export interface BenchProbe extends Probe {
  tip: string | null;
  clip: string | null;
}

/** A probe whose ground clip touches a point. */
export interface Contact {
  probe: number;
  point: string;
}
/** Two ground clips that join a supply point to another point through the scope. */
export interface Short {
  live: Contact;
  other: Contact;
}

/** Everything on the bench, as plain data. The probes belong to CH1 to CH4 and EXT. */
export interface Bench {
  generator: Generator;
  board: BoardName;
  probes: BenchProbe[];
  /** What shut the board down. It stays off until a reset. */
  shorted: Short | null;
  /** How often the push button was pressed, and whether a finger is on it. */
  presses: number;
  held: boolean;
  /** What a challenge hides in the boards. */
  unknowns: Unknowns;
  /** The signals of the Mystery board. A challenge can hide its own there. */
  mystery: Mystery;
}

/** Nothing is connected, and every trimmer starts slightly wrong. */
export const startBench = (mystery = USUAL): Bench => ({
  generator: { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 },
  board: 'Filter',
  probes: [0.22, -0.18, 0.12, -0.25, 0.1].map((trim) => ({ ten: true, trim, tip: null, clip: null })),
  shorted: null,
  presses: 0,
  held: false,
  unknowns: {},
  mystery,
});

/** The ground cable makes the generator and the filter board one place. */
const placeOf = ({ place }: Point) => (place === 'Generator' ? 'Filter' : place);
/** Only the scope connects to earth by itself. The output of the generator floats, so it needs a clip like every board. */
const hasEarth = (place: string) => place === 'Scope';

type Touch = Point['node'];

/** What a tip or a clip touches. A board that shut down holds all of its points at ground. */
function touch({ board, shorted }: Bench, point: Point): Touch {
  return shorted !== null && point.place === board ? 'gnd' : point.node;
}

export interface Wiring {
  /** What the tip touches, or null when it hangs free. */
  tip: Touch | null;
  /** How current gets back from the scope to the board. */
  ground: Ground;
  /** Where the return wire ends. */
  back: Touch;
  /** The point that the clips tie to earth. */
  earth: Touch;
  /** Whether the board has its own ground, so its reference moves away from earth. */
  loose: boolean;
  /** Other points that clips join to the earth point. */
  tied: Touch[];
}

/** How the clips on the bench connect one probe. */
export function wiringOf(bench: Bench, index: number): Wiring {
  const probe = bench.probes[index]!;
  if (probe.tip === null) return { tip: null, ground: 'wired', back: 'gnd', earth: 'gnd', loose: false, tied: [] };
  const point = pointAt(probe.tip);
  const place = placeOf(point);
  const clipOf = ({ clip }: BenchProbe): Touch | null => (clip !== null && placeOf(pointAt(clip)) === place ? touch(bench, pointAt(clip)) : null);
  const clips = bench.probes.flatMap((each) => clipOf(each) ?? []);
  const off = bench.shorted !== null && place === bench.board;
  // Every clip meets the others in the scope. The first live point becomes earth when nothing holds the ground of the board.
  const earth = hasEarth(place) || off || clips.includes('gnd') ? 'gnd' : clips[0] ?? null;
  const own = clipOf(probe);
  return {
    tip: touch(bench, point),
    ground: earth === null ? 'floating' : 'wired',
    back: own ?? earth ?? 'gnd',
    earth: earth ?? 'gnd',
    loose: earth !== null && earth !== 'gnd',
    tied: [...new Set(clips)].filter((node) => node !== (earth ?? 'gnd')),
  };
}

/** The clips that short a supply point, or null. A short needs two clips, because one alone only moves the reference. */
export function shortOn(bench: Bench): Short | null {
  const clips = bench.probes.flatMap(({ clip }, i) => (clip !== null && pointAt(clip).place === bench.board ? [{ probe: i, point: clip, node: pointAt(clip).node }] : []));
  const live = clips.findLast(({ node }) => node !== 'gnd' && CIRCUITS[node].supply);
  // Ground makes the clearer story when several clips take part.
  const other = clips.find(({ node }) => node === 'gnd') ?? clips.find(({ node }) => node !== live?.node);
  const contact = ({ probe, point }: Contact): Contact => ({ probe, point });
  return live && other ? { live: contact(live), other: contact(other) } : null;
}

/** Turn a shorted board on again. The clips that caused it come off first. */
export function resetBoard(bench: Bench): void {
  for (let short = shortOn(bench); short; short = shortOn(bench)) bench.probes[short.live.probe]!.clip = null;
  bench.shorted = null;
}
