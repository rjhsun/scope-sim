import type { Instant } from './time';

/** ampl · sin(2π · freq · t + phase) */
export interface Sine {
  ampl: number;
  freq: number;
  phase: number;
}

/**
 * Straight segments. Segment i starts at time at[i] with value[i] and has slope[i].
 * The first segment starts at 0. An infinite period makes a single event, which
 * holds the value before until it starts and its last value forever.
 */
export interface Lines {
  period: number;
  start: Instant;
  before: number;
  at: number[];
  value: number[];
  slope: number[];
}

/** What a source puts out. The parts add up. */
export interface Wave {
  offset: number;
  sines: Sine[];
  lines: Lines[];
}

export const steady = (offset: number): Wave => ({ offset, sines: [], lines: [] });

export const sine = (ampl: number, freq: number, phase = 0): Wave => ({ offset: 0, sines: [{ ampl, freq, phase }], lines: [] });

export function sum(...waves: Wave[]): Wave {
  return {
    offset: waves.reduce((total, { offset }) => total + offset, 0),
    sines: waves.flatMap(({ sines }) => sines),
    lines: waves.flatMap(({ lines }) => lines),
  };
}

export type Point = readonly [time: number, value: number];

const origin: Instant = { whole: 0, part: 0 };

/** Join points with straight lines. A repeating wave runs from its last point back to its first. */
export function polyline(points: readonly Point[], period = Infinity, start = origin): Wave {
  if (points[0]?.[0] !== 0) throw new Error('The first point must be at time 0.');
  const lines: Lines = { period, start, before: points[0]![1], at: [], value: [], slope: [] };
  points.forEach(([time, value], i) => {
    const [end, next] = points[i + 1] ?? [period, Number.isFinite(period) ? points[0]![1] : value];
    if (end < time) throw new Error('Points must be in order of time.');
    // Two points at one time make a jump.
    if (end === time) return;
    lines.at.push(time);
    lines.value.push(value);
    lines.slope.push(next === value ? 0 : (next - value) / (end - time));
  });
  return { offset: 0, sines: [], lines: [lines] };
}

/** An edge covers 10 to 90 percent in the rise time, so the full ramp takes longer. */
export const rampOf = (rise: number): number => rise / 0.8;

export interface Pulse {
  period: number;
  /** Time above the middle level. */
  width: number;
  low: number;
  high: number;
  rise: number;
  fall?: number;
}

/** A pulse train that crosses its middle level upward at time 0. */
export function pulses({ period, width, low, high, rise, fall = rise }: Pulse): Wave {
  const room = 2 * Math.min(width, period - width);
  const total = rampOf(rise) + rampOf(fall);
  // Edges that do not fit get steeper until they just meet.
  const fit = Math.min(1, room / total);
  const up = (rampOf(rise) * fit) / 2;
  const down = (rampOf(fall) * fit) / 2;
  return polyline([
    [0, (low + high) / 2], [up, high], [width - down, high], [width + down, low], [period - up, low],
  ], period);
}

/** A triangle that crosses zero upward at time 0. */
export const triangle = (ampl: number, period: number): Wave => polyline([[0, 0], [period / 4, ampl], [(3 * period) / 4, -ampl]], period);

/** Levels that change at given times. Each change starts at its time and ramps to the new level. */
export function levels(changes: readonly Point[], rise: number, options: { period?: number; before?: number; start?: Instant } = {}): Wave {
  const { period = Infinity, start } = options;
  const ramp = rampOf(rise);
  let level = options.before ?? (Number.isFinite(period) ? changes.at(-1)?.[1] : 0) ?? 0;
  const points: Point[] = [[0, level]];
  changes.forEach(([time, next], i) => {
    if (time + ramp > (changes[i + 1]?.[0] ?? period)) throw new Error('Changes are closer together than one ramp.');
    points.push([time, level], [time + ramp, next]);
    level = next;
  });
  if (Number.isFinite(period) && level !== points[0]![1]) throw new Error('A repeating wave must end at the level it starts from.');
  return polyline(points, period, start);
}

/** Send bits at a fixed rate, then idle for the rest of the period. */
export function bits(pattern: string, bitTime: number, rise: number, options: { low: number; high: number; period: number }): Wave {
  const { low, high, period } = options;
  const changes: Point[] = [];
  let level = high;
  [...pattern, '1'].forEach((bit, i) => {
    const next = bit === '0' ? low : high;
    if (next !== level) changes.push([i * bitTime, next]);
    level = next;
  });
  return levels(changes, rise, { period, before: high });
}
