import { step125 } from '../number';
import { COLUMNS } from './record';
import type { Trace } from './record';
import { DIVISIONS } from './settings';
import type { MathTrace } from './settings';

export const WINDOWS = {
  Hann: [0.5, 0.5],
  'Flat top': [0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368],
  Rectangular: [1],
} as const;
export type WindowName = keyof typeof WINDOWS;

/** Zeros fill a short record up to this length, so the curve between its few lines stays smooth. */
const SHORTEST = 4096;
/** Volts far below any trace. */
const NOTHING = 1e-12;
/** Decibels between two neighbors that still shape the curve. */
const SWING = 12;

/** Cosines and sines for every stage, one after the other. */
const turns = new Map<number, { cos: Float64Array; sin: Float64Array }>();
function turnsFor(size: number): { cos: Float64Array; sin: Float64Array } {
  let found = turns.get(size);
  if (!found) {
    found = { cos: new Float64Array(size), sin: new Float64Array(size) };
    for (let half = 1; half < size; half *= 2) {
      for (let k = 0; k < half; k++) {
        found.cos[half + k] = Math.cos((Math.PI * k) / half);
        found.sin[half + k] = -Math.sin((Math.PI * k) / half);
      }
    }
    turns.set(size, found);
  }
  return found;
}

/** Fourier transform in place. The length is a power of two. */
function transform(re: Float64Array, im: Float64Array): void {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const [a, b] = [re[i]!, im[i]!];
      re[i] = re[j]!; im[i] = im[j]!;
      re[j] = a; im[j] = b;
    }
  }
  const { cos, sin } = turnsFor(size);
  for (let half = 1; half < size; half *= 2) {
    for (let start = 0; start < size; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        // This loop runs a million times for each spectrum, so it makes no arrays.
        const i = start + k;
        const j = i + half;
        const c = cos[half + k]!;
        const s = sin[half + k]!;
        const x = re[j]! * c - im[j]! * s;
        const y = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - x; im[j] = im[i]! - y;
        re[i] = re[i]! + x; im[i] = im[i]! + y;
      }
    }
  }
}

let shape: { count: number; window: WindowName; weights: Float64Array; total: number } | null = null;
function weightsFor(count: number, window: WindowName): { weights: Float64Array; total: number } {
  if (shape?.count !== count || shape.window !== window) {
    const terms = WINDOWS[window];
    const weights = Float64Array.from({ length: count }, (_, i) => terms.reduce((sum, term, k) => sum + (k % 2 ? -term : term) * Math.cos((2 * Math.PI * k * i) / count), 0));
    shape = { count, window, weights, total: weights.reduce((sum, weight) => sum + weight, 0) };
  }
  return shape;
}

/** The RMS level of each frequency, from 0 Hz to half the sample rate. */
export function levelsOf(values: ArrayLike<number>, window: WindowName): Float64Array {
  const count = values.length;
  let size = SHORTEST;
  while (size < count) size *= 2;
  const { weights, total } = weightsFor(count, window);

  // Two real values share each complex one, which halves the work.
  const half = size / 2;
  const [re, im] = [new Float64Array(half), new Float64Array(half)];
  for (let i = 0; i < count; i++) (i & 1 ? im : re)[i >> 1] = weights[i]! * values[i]!;
  transform(re, im);
  const out = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    const a = k % half;
    const b = (half - k) % half;
    const evenRe = (re[a]! + re[b]!) / 2;
    const evenIm = (im[a]! - im[b]!) / 2;
    const oddRe = (im[a]! + im[b]!) / 2;
    const oddIm = (re[b]! - re[a]!) / 2;
    const c = Math.cos((Math.PI * k) / half);
    const s = -Math.sin((Math.PI * k) / half);
    const x = evenRe + c * oddRe - s * oddIm;
    const y = evenIm + c * oddIm + s * oddRe;
    const size = Math.sqrt(x * x + y * y) / total;
    // Every frequency but the ends also has a mirror image.
    out[k] = k === 0 || k === half ? size : size * Math.SQRT2;
  }
  return out;
}

/** The part of the spectrum on the screen, in hertz. A span of 0 means everything up to half the sample rate. */
export function spanOf({ span, center }: MathTrace, rate: number): { low: number; high: number; span: number; center: number } {
  const top = rate / 2;
  return span ? { low: center - span / 2, high: center + span / 2, span, center } : { low: 0, high: top, span: top, center: top / 2 };
}

/** The time on the screen sets how close two lines can lie, so a smaller span shows nothing new. */
const smallestSpan = (tdiv: number): number => step125(2 / tdiv, 1);

/** Set the span. One that starts at 0 Hz keeps its start, and any other keeps its center. */
function setSpan(math: MathTrace, rate: number, span: number): void {
  if (span >= rate / 2) { math.span = 0; return; }
  const view = spanOf(math, rate);
  Object.assign(math, { span, center: view.low <= 0 ? span / 2 : clampCenter(view.center, span, rate) });
}

/** Show the part of the spectrum where the signals on the screen lie. */
export const startSpan = (math: MathTrace, rate: number, tdiv: number): void => setSpan(math, rate, smallestSpan(tdiv));

/** Widen a span that a faster time scale has made too narrow. */
export function widenSpan(math: MathTrace, rate: number, tdiv: number): void {
  if (math.span && math.span < smallestSpan(tdiv)) setSpan(math, rate, smallestSpan(tdiv));
}

/** Step the span. */
export const turnSpan = (math: MathTrace, rate: number, tdiv: number, direction: number): void =>
  setSpan(math, rate, Math.max(step125(spanOf(math, rate).span, direction), smallestSpan(tdiv)));

export const clampCenter = (center: number, span: number, rate: number): number => Math.max(span / 2, Math.min(center, rate / 2 - span / 2));

/** Draw levels against frequency. Each column shows the strongest line inside it. */
export function spectrumTrace(levels: Float64Array, rate: number, math: MathTrace): Trace | null {
  const { low, span } = spanOf(math, rate);
  const bins = levels.length - 1;
  const bin = rate / 2 / bins;
  const toDivisions = (level: number) => DIVISIONS.down / 2 + (20 * Math.log10(level + NOTHING) - math.top) / math.db;
  const last = Math.min(COLUMNS, Math.floor(((rate / 2 - low) / span) * COLUMNS + 1e-6));
  if (last < 1) return null;
  const out = new Float32Array(last + 1);
  const wide = span / COLUMNS / bin;
  /** A curve through four levels finds the top of a peak that falls between two of them. */
  const between = (at: number): number => {
    const k = Math.min(bins - 1, Math.floor(at));
    const x = at - k;
    const [b, c] = [toDivisions(levels[k]!), toDivisions(levels[k + 1]!)];
    // A deep gap beside a line must not raise a false peak.
    const floor = Math.min(b, c) - SWING / math.db;
    const [a, d] = [Math.max(floor, toDivisions(levels[Math.max(0, k - 1)]!)), Math.max(floor, toDivisions(levels[Math.min(bins, k + 2)]!))];
    return b + 0.5 * x * (c - a + x * (2 * a - 5 * b + 4 * c - d + x * (3 * (b - c) + d - a)));
  };
  for (let i = 0; i <= last; i++) {
    const at = Math.max(0, Math.min(bins, (low + (i / COLUMNS) * span) / bin));
    if (wide > 1) {
      let best = 0;
      for (let k = Math.max(0, Math.ceil(at - wide / 2)), end = Math.min(bins, Math.floor(at + wide / 2)); k <= end; k++) best = Math.max(best, levels[k]!);
      out[i] = toDivisions(best);
    } else {
      out[i] = between(at);
    }
  }
  return { channel: 4, from: 0, step: 1 / COLUMNS, low: out, high: null };
}
