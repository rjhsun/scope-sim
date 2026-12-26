import type { FrontEnd } from '../circuit/probe';
import type { Measure } from './measure';

export interface Channel extends FrontEnd {
  on: boolean;
  /** Volts per division at the input. The probe ratio only changes labels and readings. */
  scale: number;
  /** Place of 0 V on the screen, in divisions above the center. */
  pos: number;
  ratio: 1 | 10;
  invert: boolean;
}

export interface Trigger {
  /** 0 to 3 for the channels, 4 for EXT, 5 for the mains line. */
  source: number;
  slope: 'Rising' | 'Falling' | 'Either';
  /** Volts at the input. */
  level: number;
  mode: 'Auto' | 'Normal';
  coupling: 'DC' | 'LF reject' | 'HF reject';
  /** Shortest time from one trigger to the next. */
  holdoff: number;
  /** Probe ratio of EXT. */
  ext: 1 | 10;
}

export interface Acquire {
  mode: 'Sample' | 'Peak detect' | 'Average';
  /** Sweeps in an average. */
  count: number;
}

/** Math uses the volts that the learner reads, so probe ratios count. */
export interface MathTrace {
  op: 'Off' | 'A + B' | 'A − B' | 'A × B';
  a: number;
  b: number;
  /** Units per division. */
  scale: number;
  pos: number;
}

/** Two time and two voltage cursors. A channel keeps its voltages at the input, like the trigger level. */
export interface Cursors {
  on: boolean;
  /** 0 to 3 for the channels, 4 for the math trace. */
  source: number;
  x: [first: number, second: number];
  y: [first: number, second: number];
}

export interface Settings {
  channels: Channel[];
  /** Seconds per division. */
  tdiv: number;
  /** Time from the trigger to the center of the screen. */
  delay: number;
  trigger: Trigger;
  /** Points in a record. */
  memory: number;
  acquire: Acquire;
  math: MathTrace;
  measures: Measure[];
  cursors: Cursors;
  /** Brightness in percent. */
  display: { trace: number; grid: number };
}

export const DIVISIONS = { across: 10, down: 8 };
export const LIMITS = { tdiv: [5e-9, 0.1], scale: [2e-3, 5], pos: 8, level: 6, ext: 8 } as const;
export const SHORTEST_HOLDOFF = 6e-8;
export const FASTEST_RATE = 1e9;

export const defaults = (): Settings => ({
  channels: [0, 1, 2, 3].map((i) => ({ on: i === 0, scale: 1, pos: 0, ratio: 1, coupling: 'DC', limit: false, invert: false })),
  tdiv: 1e-4,
  delay: 0,
  trigger: { source: 0, slope: 'Rising', level: 0, mode: 'Auto', coupling: 'DC', holdoff: SHORTEST_HOLDOFF, ext: 1 },
  memory: 1e5,
  acquire: { mode: 'Sample', count: 16 },
  math: { op: 'Off', a: 0, b: 1, scale: 1, pos: 0 },
  measures: [],
  cursors: { on: false, source: 0, x: [-2.5e-4, 2.5e-4], y: [-2, 2] },
  display: { trace: 80, grid: 35 },
});

/** Math also takes samples of its sources while their traces are off. */
export const isAcquired = ({ channels, math }: Settings, i: number): boolean => channels[i]!.on || (math.op !== 'Off' && (math.a === i || math.b === i));

/** Channels share the converters, and the memory has to cover the screen. */
export function sampleRate(settings: Settings): number {
  const { channels, memory, tdiv } = settings;
  const on = channels.filter((_, i) => isAcquired(settings, i)).length;
  return Math.min(FASTEST_RATE / (on > 2 ? 4 : on > 1 ? 2 : 1), memory / (DIVISIONS.across * tdiv));
}
