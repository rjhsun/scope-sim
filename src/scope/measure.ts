import { clamp } from '../number';
import { TAPS, interpolate, readSamples } from './record';
import type { Record } from './record';
import { DIVISIONS } from './settings';
import type { Settings } from './settings';

/** Every measurement and its unit. */
export const MEASURES = {
  'Peak to peak': 'V', Maximum: 'V', Minimum: 'V', Amplitude: 'V', Top: 'V', Base: 'V', Mean: 'V', 'DC RMS': 'V', 'AC RMS': 'V', Overshoot: '%',
  Frequency: 'Hz', Period: 's', '+ Width': 's', '− Width': 's', 'Duty cycle': '%', 'Rise time': 's', 'Fall time': 's', Delay: 's', Phase: '°',
} as const;
export type MeasureType = keyof typeof MEASURES;
/** These compare two channels. Both are positive when the second channel comes later. */
export const isPaired = (type: MeasureType): boolean => type === 'Delay' || type === 'Phase';

export interface Measure {
  type: MeasureType;
  source: number;
  /** The second channel of a paired measurement. */
  to: number | null;
}

export interface Reading {
  /** Not a number when the screen does not hold enough. */
  value: number;
  /** The trace runs off the screen, so the value is doubtful. */
  clipped: boolean;
  /** The samples lie too far apart, so the true value is smaller. */
  limited: boolean;
}

/** These come out right even when the trace runs off the screen. */
const STEADY: readonly MeasureType[] = ['Frequency', 'Period', 'Delay', 'Phase'];
/** Traces lower than this many divisions have no edges to time. Noise alone reaches half of it. */
const SMALLEST = 0.4;
/** Noise crosses a level more than once within this many divisions. */
const JITTER = 0.12;
/** Interpolate a record until the screen holds this many points. */
const ENOUGH = 2000;
/** How much two periods may differ before the signals count as unrelated. */
const UNRELATED = 0.02;

interface Edge { up: boolean; time: number; index: number }
/** One trace as the screen shows it, in divisions above its 0 V. */
interface Shape {
  values: Float64Array;
  step: number;
  /** Time between two values that the scope really took. */
  spacing: number;
  clipped: boolean;
  low: number; high: number; base: number; top: number;
  edges: Edge[];
  period: number;
}

/** Take readings from the part of a record that is on the screen. */
export function readings(record: Record | undefined, settings: Settings): Reading[] {
  const shapes = new Map<number, Shape | null>();
  const shapeOf = (channel: number): Shape | null => {
    let shape = shapes.get(channel);
    if (shape === undefined) shapes.set(channel, shape = record?.inputs[channel] && settings.channels[channel]!.on ? look(record, channel, settings) : null);
    return shape;
  };
  return settings.measures.map(({ type, source, to }) => {
    const [a, b] = [shapeOf(source), to === null ? null : shapeOf(to)];
    if (!a || (to !== null && !b)) return { value: NaN, clipped: false, limited: false };
    const { scale, ratio } = settings.channels[source]!;
    const value = calculate(type, a, b);
    return {
      value: MEASURES[type] === 'V' ? value * scale * ratio : value,
      clipped: a.clipped && !STEADY.includes(type),
      limited: (type === 'Rise time' || type === 'Fall time') && value < 2 * a.spacing,
    };
  });
}

function look(record: Record, channel: number, { tdiv, delay, channels }: Settings): Shape | null {
  const { scale, pos, invert } = channels[channel]!;
  const { first, step, count } = record;
  const left = delay - (DIVISIONS.across / 2) * tdiv;
  const start = Math.max(0, Math.ceil((left - first) / step - 1e-6));
  const end = Math.min(count - 1, Math.floor((left + DIVISIONS.across * tdiv - first) / step + 1e-6));
  const taken = end - start + 1;
  if (taken < 2) return null;

  const size = invert === record.inputs[channel]!.invert ? scale : -scale;
  const parts = Math.max(1, Math.ceil(ENOUGH / taken));
  let values: Float64Array;
  if (parts > 1) {
    const base = Math.max(0, start - TAPS);
    const samples = readSamples(record, channel, base, Math.min(count - 1, end + TAPS) - base + 1);
    values = Float64Array.from({ length: (taken - 1) * parts + 1 }, (_, i) => interpolate(samples, start - base + i / parts) / size);
  } else values = Float64Array.from(readSamples(record, channel, start, taken), (volts) => volts / size);

  // The scope reads its own screen, so a trace that runs off gives a wrong answer.
  let [low, high, clipped] = [Infinity, -Infinity, false];
  const [bottom, limit] = [-DIVISIONS.down / 2 - pos, DIVISIONS.down / 2 - pos];
  for (let i = 0; i < values.length; i++) {
    const value = values[i]!;
    if (value < bottom || value > limit) { clipped = true; values[i] = clamp(value, bottom, limit); }
    low = Math.min(low, values[i]!);
    high = Math.max(high, values[i]!);
  }
  const [base, top] = flats(values, low, high);
  const shape: Shape = { values, step: step / parts, spacing: step * (record.peaks ? 2 : 1), clipped, low, high, base, top, edges: [], period: NaN };
  if (high - low >= SMALLEST) shape.edges = edgesOf(shape);
  shape.period = periodOf(shape.edges);
  return shape;
}

const BINS = 512;
/** The level that each half of a trace rests at. A smooth wave rests nowhere, so its peaks count. */
function flats(values: Float64Array, low: number, high: number): [base: number, top: number] {
  const height = high - low;
  if (!(height > 0)) return [low, high];
  const bins = new Uint32Array(BINS);
  for (const value of values) bins[Math.min(BINS - 1, Math.floor(((value - low) / height) * BINS))]!++;
  const near = Math.max(0.02 * height, Math.min(0.06, 0.05 * height));
  const rest = (from: number, to: number, peak: number): number => {
    let total = 0;
    for (let i = from; i < to; i++) total += bins[i]!;
    let [i, passed] = [from, bins[from]!];
    while (passed < total / 2) passed += bins[++i]!;
    const middle = low + ((i + 0.5) / BINS) * height;
    let [sum, count] = [0, 0];
    for (const value of values) if (Math.abs(value - middle) < near) { sum += value; count++; }
    return count > 0.4 * total ? sum / count : peak;
  };
  return [rest(0, BINS / 2, low), rest(BINS / 2, BINS, high)];
}

function edgesOf({ values, step, base, top }: Shape): Edge[] {
  const half = (base + top) / 2;
  const margin = Math.min(Math.max(0.1 * (top - base), JITTER), 0.4 * (top - base));
  const found: Edge[] = [];
  let up: boolean | null = null;
  /** The last value that was clearly on its side. */
  let last = 0;
  for (let i = 0; i < values.length; i++) {
    const now = values[i]! > half + margin ? true : values[i]! < half - margin ? false : null;
    if (now === null) continue;
    if (up !== null && now !== up) {
      // Noise can cross the level several times. The share of values on each side then finds the middle without a bias.
      let [crossings, before, index] = [0, 0, last + 1];
      for (let k = last + 1; k <= i; k++) {
        if (values[k]! > half !== now) before++;
        if (values[k]! > half !== values[k - 1]! > half) { crossings++; index = k; }
      }
      const [a, b] = [values[index - 1]!, values[index]!];
      const place = crossings === 1 ? index - 1 + clamp((half - a) / (b - a) || 0, 0, 1) : last + before + 0.5;
      found.push({ up: now, index: crossings === 1 ? index : Math.max(1, Math.ceil(place)), time: place * step });
    }
    [up, last] = [now, i];
  }
  return found;
}

function periodOf(edges: Edge[]): number {
  for (const up of [true, false]) {
    const same = edges.filter((edge) => edge.up === up);
    if (same.length > 1) return (same.at(-1)!.time - same[0]!.time) / (same.length - 1);
  }
  return NaN;
}

/** Time from one edge to the next. */
function width({ edges }: Shape, up: boolean): number {
  const i = edges.findIndex((edge, k) => edge.up === up && edges[k + 1]);
  return i < 0 ? NaN : edges[i + 1]!.time - edges[i]!.time;
}

/** Time between the 10 and 90 percent points of the first edge that shows both. */
function transition({ values, step, base, top, edges }: Shape, up: boolean): number {
  const levels = [base + 0.1 * (top - base), base + 0.9 * (top - base)] as const;
  const [from, to] = up ? levels : [levels[1], levels[0]];
  const past = (value: number, level: number) => (up ? value >= level : value <= level);
  for (const edge of edges) {
    if (edge.up !== up) continue;
    let [a, b] = [edge.index - 1, edge.index];
    while (a >= 0 && past(values[a]!, from)) a--;
    while (b < values.length && !past(values[b]!, to)) b++;
    if (a < 0 || b === values.length) continue;
    const place = (i: number, level: number) => i + clamp((level - values[i]!) / (values[i + 1]! - values[i]!) || 0, 0, 1);
    return Math.max(0, place(b - 1, to) - place(a, from)) * step;
  }
  return NaN;
}

function delay(a: Shape, b: Shape): number {
  const rising = ({ edges }: Shape) => edges.filter(({ up }) => up).map(({ time }) => time);
  const mine = rising(a);
  const from = mine[mine.length >> 1];
  if (from === undefined) return NaN;
  return rising(b).map((time) => time - from).sort((x, y) => Math.abs(x) - Math.abs(y))[0] ?? NaN;
}

function calculate(type: MeasureType, shape: Shape, other: Shape | null): number {
  const { values, low, high, base, top, period } = shape;
  const mean = () => values.reduce((total, value) => total + value, 0) / values.length;
  const rms = (around: number) => Math.sqrt(values.reduce((total, value) => total + (value - around) ** 2, 0) / values.length);
  switch (type) {
    case 'Peak to peak': return high - low;
    case 'Maximum': return high;
    case 'Minimum': return low;
    case 'Amplitude': return top - base;
    case 'Top': return top;
    case 'Base': return base;
    case 'Mean': return mean();
    case 'DC RMS': return rms(0);
    case 'AC RMS': return rms(mean());
    case 'Overshoot': return top > base ? (100 * (high - top)) / (top - base) : NaN;
    case 'Frequency': return 1 / period;
    case 'Period': return period;
    case '+ Width': return width(shape, true);
    case '− Width': return width(shape, false);
    case 'Duty cycle': return (100 * width(shape, true)) / period;
    case 'Rise time': return transition(shape, true);
    case 'Fall time': return transition(shape, false);
    case 'Delay': return delay(shape, other!);
    case 'Phase': {
      const turns = delay(shape, other!) / period;
      // Signals with different periods have no fixed phase.
      return Math.abs(other!.period / period - 1) < UNRELATED ? 360 * (turns - Math.round(turns)) : NaN;
    }
  }
}
