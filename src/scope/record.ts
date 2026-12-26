import { sample } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { clamp } from '../number';
import { noise } from '../signals/noise';
import { later } from '../signals/time';
import type { Instant } from '../signals/time';
import { peaks } from './peaks';
import { levelsOf, spectrumTrace } from './spectrum';
import { DIVISIONS, FASTEST_RATE } from './settings';
import type { Channel, Settings } from './settings';

/** Steps of the 8 bit converter in one division. The range covers a little more than the screen. */
const STEPS = 25;
/** Random noise, in divisions and in volts at the input. */
const NOISE = { divisions: 0.02, volts: 1e-4 };

const LEVELS = new Float64Array(256);
const TABLE = Float32Array.from({ length: 1 << 16 }, (_, i) => noise(1, i));

/**
 * One capture. It keeps the signals rather than the samples, and works out any sample on demand.
 * The same sample always comes out the same, noise included.
 */
export interface Record {
  trigger: Instant;
  triggered: boolean;
  /** Time of the first sample after the trigger. Negative times come before it. */
  first: number;
  step: number;
  count: number;
  seed: number;
  /** Whether each pair of samples holds the lowest and the highest value of its time. */
  peaks: boolean;
  /** Averages over several sweeps, in place of the samples. */
  means: (Float64Array | null)[] | null;
  inputs: ({ signal: Signal; scale: number; pos: number; invert: boolean } | null)[];
}

/** Whether peak detect sees more than the samples do. At the fastest rate it takes every one of them anyway. */
export const gainsFromPeaks = (step: number): boolean => step > 1.01 / FASTEST_RATE;

let buffer = new Float64Array(0);

/** Read samples from the memory, in volts at the input. The result stays valid until the next call. */
export function readSamples(record: Record, channel: number, from: number, count: number): Float64Array {
  if (record.means) return record.means[channel]!.subarray(from, from + count);
  if (buffer.length < count) buffer = new Float64Array(count);
  const out = buffer.subarray(0, count);
  const { signal, scale, pos } = record.inputs[channel]!;
  const time = (index: number) => later(record.trigger, record.first + index * record.step);
  if (record.peaks) {
    const pair = from >> 1;
    const { low, high } = peaks(signal, time(2 * pair), 2 * record.step, ((from + count + 1) >> 1) - pair);
    for (let i = 0; i < count; i++) {
      const index = from + i;
      out[i] = (index & 1 ? high : low)[(index >> 1) - pair]!;
    }
  } else sample(signal, time(from), record.step, out);
  const spread = Math.hypot(NOISE.divisions, NOISE.volts / scale);
  const start = record.seed * 7919 + channel * 16411 + from;
  // The converter has only 256 levels, so work out their volts once. This loop runs for every sample.
  for (let i = 0; i < 256; i++) LEVELS[i] = ((i - 128) / STEPS - pos) * scale;
  const [gain, middle, shake] = [STEPS / scale, pos * STEPS + 128.5, spread * STEPS];
  for (let i = 0; i < count; i++) {
    const level = out[i]! * gain + middle + shake * TABLE[(start + i) & 0xffff]!;
    out[i] = LEVELS[level < 0 ? 0 : level >= 256 ? 255 : level | 0]!;
  }
  return out;
}

/** A line across the screen. Places run from 0 to 1 across, and values are divisions above the center. */
export interface Trace {
  /** 0 to 3 for the channels, 4 for math. */
  channel: number;
  from: number;
  step: number;
  /** The value at each place, or the lowest one where a column holds many samples. */
  low: Float32Array;
  high: Float32Array | null;
}

/** Columns in the full width. Two for each pixel of the original panel size. */
export const COLUMNS = 712;
/** Samples on each side that shape an interpolated point. */
export const TAPS = 10;

type Read = (from: number, count: number) => Float64Array;

/** Turn the part of a record that is on the screen into a trace, or null when none of it is. */
export function view(record: Record, channel: number, settings: Settings, { scale, pos, invert }: Channel): Trace | null {
  // A record that was taken the other way up turns over at once.
  const size = invert === record.inputs[channel]!.invert ? scale : -scale;
  return trace(record, channel, settings, (from, count) => readSamples(record, channel, from, count), (volts) => volts / size + pos);
}

/** The math trace, or null when the record lacks one of its sources. */
export function mathView(record: Record, settings: Settings): Trace | null {
  const { op, a, b, scale, pos } = settings.math;
  const [first, second] = [record.inputs[a], record.inputs[b]];
  if (op === 'Off' || !first) return null;
  if (op === 'FFT') {
    const { start, end } = onScreen(record, settings);
    if (end - start < 8) return null;
    const { ratio } = settings.channels[a]!;
    const values = Float64Array.from(readSamples(record, a, start, end - start + 1), (volts) => volts * ratio);
    return spectrumTrace(levelsOf(values, settings.math.window), 1 / record.step, settings.math);
  }
  if (!second) return null;
  // The volts that the learner reads, the right way up.
  const factor = (channel: number, { invert }: { invert: boolean }) => settings.channels[channel]!.ratio * (settings.channels[channel]!.invert === invert ? 1 : -1);
  const [p, q] = [factor(a, first), factor(b, second)];
  const combine = { 'A + B': (x: number, y: number) => x + y, 'A − B': (x: number, y: number) => x - y, 'A × B': (x: number, y: number) => x * y }[op];
  const read: Read = (from, count) => {
    const values = Float64Array.from(readSamples(record, a, from, count));
    const others = readSamples(record, b, from, count);
    for (let i = 0; i < count; i++) values[i] = combine(p * values[i]!, q * others[i]!);
    return values;
  };
  return trace(record, 4, settings, read, (value) => value / scale + pos);
}

/** The first and last sample on the screen. */
export function onScreen({ first, step, count }: Record, { tdiv, delay }: Settings): { start: number; end: number } {
  const left = delay - (DIVISIONS.across / 2) * tdiv;
  return {
    start: Math.max(0, Math.ceil((left - first) / step - 1e-6)),
    end: Math.min(count - 1, Math.floor((left + DIVISIONS.across * tdiv - first) / step + 1e-6)),
  };
}

function trace(record: Record, channel: number, settings: Settings, read: Read, toDivisions: (value: number) => number): Trace | null {
  const { tdiv, delay } = settings;
  const width = DIVISIONS.across * tdiv;
  const left = delay - width / 2;
  const { first, step, count } = record;
  const place = (index: number) => (first + index * step - left) / width;
  const { start, end } = onScreen(record, settings);
  const across = width / step;

  if (across < COLUMNS) {
    // Few samples. Draw the smooth curve that passes through them.
    const lastColumn = Math.min(COLUMNS, Math.floor(place(count - 1) * COLUMNS + 1e-6));
    const firstColumn = Math.max(0, Math.ceil(place(0) * COLUMNS - 1e-6));
    if (lastColumn < firstColumn) return null;
    const base = Math.max(0, start - TAPS);
    const values = read(base, Math.min(count - 1, end + TAPS) - base + 1);
    const low = new Float32Array(lastColumn - firstColumn + 1);
    for (let i = 0; i < low.length; i++) {
      const at = (left + ((firstColumn + i) / COLUMNS) * width - first) / step - base;
      low[i] = toDivisions(interpolate(values, at));
    }
    return { channel, from: firstColumn / COLUMNS, step: 1 / COLUMNS, low, high: null };
  }

  if (end < start) return null;
  const values = read(start, end - start + 1);
  if (across < 2 * COLUMNS) return { channel, from: place(start), step: step / width, low: Float32Array.from(values, toDivisions), high: null };

  // Many samples. Draw the range that each column covers.
  const firstColumn = clamp(Math.floor(place(start) * COLUMNS), 0, COLUMNS - 1);
  const lastColumn = clamp(Math.floor(place(end) * COLUMNS), 0, COLUMNS - 1);
  const low = new Float32Array(lastColumn - firstColumn + 1);
  const high = new Float32Array(low.length);
  const [origin, pace] = [place(start) * COLUMNS - firstColumn, (step / width) * COLUMNS];
  for (let column = 0, i = 0; column < low.length; column++) {
    const stop = column === low.length - 1 ? values.length : Math.min(values.length, Math.ceil((column + 1 - origin) / pace));
    let [bottom, top] = [Infinity, -Infinity];
    for (; i < stop; i++) {
      const value = values[i]!;
      if (value < bottom) bottom = value;
      if (value > top) top = value;
    }
    low[column] = bottom;
    high[column] = top;
  }
  for (let i = 0; i < low.length; i++) {
    const ends = [toDivisions(low[i]!), toDivisions(high[i]!)] as const;
    low[i] = Math.min(...ends);
    high[i] = Math.max(...ends);
  }
  return { channel, from: (firstColumn + 0.5) / COLUMNS, step: 1 / COLUMNS, low, high };
}

/** sin(x)/x interpolation with a smooth window. */
export function interpolate(values: Float64Array, at: number): number {
  const near = Math.floor(at);
  const part = at - near;
  if (part < 1e-9) return values[clamp(near, 0, values.length - 1)]!;
  const wave = Math.sin(Math.PI * part) / Math.PI;
  let total = 0;
  let weights = 0;
  for (let k = 1 - TAPS; k <= TAPS; k++) {
    const x = part - k;
    const weight = ((k & 1 ? -wave : wave) / x) * (0.5 + 0.5 * Math.cos((Math.PI * x) / TAPS));
    total += weight * values[clamp(near + k, 0, values.length - 1)]!;
    weights += weight;
  }
  return total / weights;
}
