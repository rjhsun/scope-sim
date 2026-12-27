import { clamp } from '../number';
import type { FrontEnd } from '../circuit/probe';
import type { Measure } from './measure';
import type { WindowName } from './spectrum';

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
  type: 'Edge' | 'Pulse width';
  /** 0 to 3 for the channels, 4 for EXT, 5 for the mains line. */
  source: number;
  slope: 'Rising' | 'Falling' | 'Either';
  /** Which pulses count, and whether they must be shorter or longer than width in seconds. */
  polarity: 'Positive' | 'Negative';
  when: 'Shorter' | 'Longer';
  width: number;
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
  op: 'Off' | 'A + B' | 'A − B' | 'A × B' | 'FFT';
  /** The function that the Math key turns on again. */
  last: 'A + B' | 'A − B' | 'A × B' | 'FFT';
  /** Whether the trace was on before. Its first scale comes from the channels. */
  used: boolean;
  a: number;
  b: number;
  /** Units per division. */
  scale: number;
  pos: number;
  /** The FFT keeps its span and center in hertz. A span of 0 shows everything. */
  span: number;
  center: number;
  /** Decibels per division, and dBV at the top of the screen. */
  db: number;
  top: number;
  window: WindowName;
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
  /** The part of the screen that Zoom spreads out below it, on its own time scale. */
  zoom: { on: boolean; tdiv: number; delay: number };
  trigger: Trigger;
  /** Points in a record. */
  memory: number;
  acquire: Acquire;
  math: MathTrace;
  measures: Measure[];
  cursors: Cursors;
  /** Brightness in percent, and whether old traces stay on the screen. */
  display: { trace: number; grid: number; persist: boolean };
}

export const DIVISIONS = { across: 10, down: 8 };
export const LIMITS = { tdiv: [5e-9, 0.1], scale: [2e-3, 5], level: 6, ext: 8 } as const;
export const SHORTEST_HOLDOFF = 6e-8;
/** Range of the pulse width trigger, in seconds. */
export const PULSE_LIMITS = [1e-8, 1] as const;
export const FASTEST_RATE = 1e9;

/** How far 0 V moves from the center, in volts at the input, for scales up to a limit. These are the ranges of a Rigol DHO804. */
const OFFSETS = [[0.065, 1], [0.27, 8], [2.75, 20], [Infinity, 100]] as const;
/** Put 0 V somewhere, in divisions above the center, within the range of the scale. */
export function moveTo(channel: Channel, pos: number): void {
  const most = OFFSETS.find(([scale]) => channel.scale <= scale)![1] / channel.scale;
  channel.pos = clamp(pos, -most, most);
}
/** A new scale spreads the trace out from 0 V, or from the edge of the screen that 0 V lies beyond. */
export function rescale(channel: Channel, scale: number): void {
  const { scale: before, pos } = channel;
  const still = clamp(pos, -DIVISIONS.down / 2, DIVISIONS.down / 2);
  channel.scale = scale;
  moveTo(channel, still + ((pos - still) * before) / scale);
}

/** The Level knob moves in 20 steps for each division. */
export const levelStep = ({ trigger, channels }: Settings): number => (channels[trigger.source]?.scale ?? 1 / trigger.ext) / 20;
/** The nearest level that the knob can reach. */
export const settle = (level: number, step: number): number => Math.round(level / step) * step + 0;

export const defaults = (): Settings => ({
  channels: [0, 1, 2, 3].map((i) => ({ on: i === 0, scale: 1, pos: 0, ratio: 1, coupling: 'DC', limit: false, invert: false })),
  tdiv: 1e-4,
  delay: 0,
  zoom: { on: false, tdiv: 2e-5, delay: 0 },
  trigger: { type: 'Edge', source: 0, slope: 'Rising', polarity: 'Positive', when: 'Shorter', width: 1e-7, level: 0, mode: 'Auto', coupling: 'DC', holdoff: SHORTEST_HOLDOFF, ext: 1 },
  memory: 1e5,
  acquire: { mode: 'Sample', count: 16 },
  math: { op: 'Off', last: 'A + B', used: false, a: 0, b: 1, scale: 1, pos: 0, span: 0, center: 0, db: 10, top: 20, window: 'Hann' },
  measures: [],
  cursors: { on: false, source: 0, x: [-2.5e-4, 2.5e-4], y: [-2, 2] },
  display: { trace: 80, grid: 50, persist: false },
});

/** The settings with the time scale that the Horizontal knobs and the cursors work on. Zoom puts it on a part of the screen. */
export function detail(settings: Settings): Settings {
  const { zoom, tdiv, delay } = settings;
  if (!zoom.on) return settings;
  const inner = Math.min(zoom.tdiv, tdiv);
  const room = (DIVISIONS.across / 2) * (tdiv - inner);
  return { ...settings, tdiv: inner, delay: clamp(zoom.delay, delay - room, delay + room) };
}

/** Math also takes samples of its sources while their traces are off. */
export const isAcquired = ({ channels, math }: Settings, i: number): boolean => channels[i]!.on || (math.op !== 'Off' && (math.a === i || (math.op !== 'FFT' && math.b === i)));

/** The rate of the converters, which the channels share. */
function fullRate(settings: Settings): number {
  const on = settings.channels.filter((_, i) => isAcquired(settings, i)).length;
  return FASTEST_RATE / (on > 2 ? 4 : on > 1 ? 2 : 1);
}
/** The memory has to cover the screen. */
export const sampleRate = (settings: Settings): number => Math.min(fullRate(settings), settings.memory / (DIVISIONS.across * settings.tdiv));
/** Whether the memory keeps only some of what the converters take. */
export const isThinned = (settings: Settings): boolean => sampleRate(settings) < 0.99 * fullRate(settings);
