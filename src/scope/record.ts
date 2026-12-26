import { sample } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { clamp } from '../number';
import { noise } from '../signals/noise';
import { later } from '../signals/time';
import type { Instant } from '../signals/time';
import { DIVISIONS } from './settings';
import type { Channel, Settings } from './settings';

/** Steps of the 8 bit converter in one division. The range covers a little more than the screen. */
const STEPS = 25;
/** Random noise, in divisions and in volts at the input. */
const NOISE = { divisions: 0.02, volts: 1e-4 };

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
  inputs: ({ signal: Signal; scale: number; pos: number; invert: boolean } | null)[];
}

let buffer = new Float64Array(0);

/** Read samples from the memory, in volts at the input. The result stays valid until the next call. */
export function readSamples(record: Record, channel: number, from: number, count: number): Float64Array {
  if (buffer.length < count) buffer = new Float64Array(count);
  const out = buffer.subarray(0, count);
  const { signal, scale, pos } = record.inputs[channel]!;
  sample(signal, later(record.trigger, record.first + from * record.step), record.step, out);
  const spread = Math.hypot(NOISE.divisions, NOISE.volts / scale);
  const start = record.seed * 7919 + channel * 16411 + from;
  for (let i = 0; i < count; i++) {
    const place = out[i]! / scale + pos + spread * TABLE[(start + i) & 0xffff]!;
    out[i] = (clamp(Math.round(place * STEPS), -128, 127) / STEPS - pos) * scale;
  }
  return out;
}

/** A line across the screen. Places run from 0 to 1 across, and values are divisions above the center. */
export interface Trace {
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
const TAPS = 10;

/** Turn the part of a record that is on the screen into a trace, or null when none of it is. */
export function view(record: Record, channel: number, { tdiv, delay }: Settings, { scale, pos, invert }: Channel): Trace | null {
  const width = DIVISIONS.across * tdiv;
  const left = delay - width / 2;
  const { first, step, count } = record;
  const place = (index: number) => (first + index * step - left) / width;
  const start = Math.max(0, Math.ceil((left - first) / step - 1e-6));
  const end = Math.min(count - 1, Math.floor((left + width - first) / step + 1e-6));
  const across = width / step;
  // A record that was taken the other way up turns over at once.
  const size = invert === record.inputs[channel]!.invert ? scale : -scale;
  const toDivisions = (volts: number) => volts / size + pos;

  if (across < COLUMNS) {
    // Few samples. Draw the smooth curve that passes through them.
    const lastColumn = Math.min(COLUMNS, Math.floor(place(count - 1) * COLUMNS + 1e-6));
    const firstColumn = Math.max(0, Math.ceil(place(0) * COLUMNS - 1e-6));
    if (lastColumn < firstColumn) return null;
    const base = Math.max(0, start - TAPS);
    const values = readSamples(record, channel, base, Math.min(count - 1, end + TAPS) - base + 1);
    const low = new Float32Array(lastColumn - firstColumn + 1);
    for (let i = 0; i < low.length; i++) {
      const at = (left + ((firstColumn + i) / COLUMNS) * width - first) / step - base;
      low[i] = toDivisions(interpolate(values, at));
    }
    return { channel, from: firstColumn / COLUMNS, step: 1 / COLUMNS, low, high: null };
  }

  if (end < start) return null;
  const values = readSamples(record, channel, start, end - start + 1);
  if (across < 2 * COLUMNS) return { channel, from: place(start), step: step / width, low: Float32Array.from(values, toDivisions), high: null };

  // Many samples. Draw the range that each column covers.
  const firstColumn = clamp(Math.floor(place(start) * COLUMNS), 0, COLUMNS - 1);
  const lastColumn = clamp(Math.floor(place(end) * COLUMNS), 0, COLUMNS - 1);
  const low = new Float32Array(lastColumn - firstColumn + 1).fill(Infinity);
  const high = new Float32Array(low.length).fill(-Infinity);
  const [origin, pace] = [place(start) * COLUMNS - firstColumn, (step / width) * COLUMNS];
  for (let i = 0; i < values.length; i++) {
    const column = clamp(Math.floor(origin + i * pace), 0, low.length - 1);
    const value = values[i]!;
    if (value < low[column]!) low[column] = value;
    if (value > high[column]!) high[column] = value;
  }
  for (let i = 0; i < low.length; i++) {
    const ends = [toDivisions(low[i]!), toDivisions(high[i]!)] as const;
    low[i] = Math.min(...ends);
    high[i] = Math.max(...ends);
  }
  return { channel, from: (firstColumn + 0.5) / COLUMNS, step: 1 / COLUMNS, low, high };
}

/** sin(x)/x interpolation with a smooth window. */
function interpolate(values: Float64Array, at: number): number {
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
