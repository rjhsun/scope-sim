import { valueAt } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { between, later, phaseIn, wrap } from '../signals/time';
import type { Instant } from '../signals/time';

/** Times in a cycle where a part of a signal can turn. It runs one way between them, or nearly so. */
export interface Grid {
  period: number;
  start: Instant;
  at: number[];
  /** Amplitude of a sine. Anything else always counts. */
  size: number;
  /** The part by itself, around 0 V. */
  part: Signal;
}

/** Points in one cycle of a sine. */
const SINE_POINTS = 32;
/** Where to look at a decay, in time constants. */
const DECAY = [0.3, 0.7, 1.2, 2, 3, 5, 8];
/** A decay below this many volts no longer matters. */
const GONE = 1e-6;
/** A curve that strays less than this many volts from a straight line counts as straight. */
const STRAIGHT = 2e-5;
const origin: Instant = { whole: 0, part: 0 };

const known = new WeakMap<Signal, Grid[]>();

export function gridsOf(signal: Signal): Grid[] {
  const found = known.get(signal);
  if (found) return found;
  const grids: Grid[] = signal.sines.filter(({ ampl }) => ampl > 1e-9).map(({ ampl, freq, phase }) => ({
    part: { offset: 0, sines: [{ ampl, freq, phase }], runs: [] }, period: 1 / freq, start: origin, at: Array.from({ length: SINE_POINTS }, (_, i) => i / SINE_POINTS / freq), size: ampl,
  }));
  for (const run of signal.runs) {
    const { lines, poles, startRe, startIm } = run;
    const at: number[] = [];
    lines.at.forEach((begin, i) => {
      const length = (lines.at[i + 1] ?? lines.period) - begin;
      const offsets = [0];
      let bow = 0;
      poles.forEach(({ re, im }, m) => {
        const k = i * poles.length + m;
        // How many time constants pass before it is gone.
        const life = Math.log((Math.abs(startRe[k]!) + Math.abs(startIm[k]!)) / GONE);
        if (!(life > 0)) return;
        // A slow pole bends the whole segment, and its peak can lie anywhere inside.
        const turn = Math.hypot(re, im) * length;
        if (turn < 2) bow += ((Math.abs(startRe[k]!) + Math.abs(startIm[k]!)) * turn ** 2) / 8;
        if (im === 0) offsets.push(...DECAY.filter((x) => x < life).map((x) => x / -re));
        else {
          const step = (2 * Math.PI) / Math.abs(im) / 10;
          for (let n = 1; n <= 80 && n * step * -re < Math.min(7, life); n++) offsets.push(n * step);
        }
      });
      if (bow > STRAIGHT) {
        const parts = Math.min(16, 1 + Math.ceil(Math.sqrt(bow / STRAIGHT)));
        for (let n = 1; n < parts; n++) offsets.push((n / parts) * length);
      }
      at.push(...offsets.filter((x) => x < length).map((x) => begin + x));
    });
    grids.push({ part: { offset: 0, sines: [], runs: [run] }, period: lines.period, start: lines.start, at: [...new Set(at)].sort((a, b) => a - b), size: Infinity });
  }
  known.set(signal, grids);
  return grids;
}

/**
 * Walks through every time that matters, in seconds after a starting moment.
 * A quick walk passes over sines up to a small size, and lets the fastest sine set the pace for the slower ones.
 */
class Walk {
  private readonly parts: { at: number[]; period: number; base: number; next: number }[];

  constructor(signal: Signal, from: Instant, small?: number) {
    let grids = gridsOf(signal);
    if (small !== undefined) {
      grids = grids.filter(({ size }) => size > small);
      const fastest = Math.min(...grids.map(({ size, period }) => (size < Infinity ? period : Infinity)));
      grids = grids.filter(({ size, period }) => size === Infinity || period === fastest);
    }
    this.parts = grids.map(({ at, period, start }) => {
      const phase = Number.isFinite(period) ? wrap(phaseIn(from, period) - phaseIn(start, period), period) : between(start, from);
      const next = at.findIndex((t) => t > phase);
      return next >= 0 ? { at, period, base: -phase, next } : { at, period, base: period - phase, next: 0 };
    });
  }

  next(): number {
    let best = Infinity;
    for (const { at, base, next } of this.parts) best = Math.min(best, base + at[next]!);
    if (best === Infinity) return best;
    for (const part of this.parts) {
      // Parts that share a time move on together.
      while (part.base + part.at[part.next]! <= best) {
        part.next++;
        if (part.next === part.at.length) { part.next = 0; part.base += part.period; }
      }
    }
    return best;
  }
}

export interface Edge {
  slope: 'Rising' | 'Falling' | 'Either';
  level: number;
  /** How far the signal must move past the level before the next edge counts. */
  hysteresis: number;
}

/** Whether the signal has been far enough from the level for an edge to count. */
export interface Primed {
  below: boolean;
  above: boolean;
  /** When the pulse began that is still going on. */
  opened: Instant | null;
}

export interface Pulse extends Omit<Edge, 'slope'> {
  polarity: 'Positive' | 'Negative';
  when: 'Shorter' | 'Longer';
  width: number;
}

/**
 * Walk through the edges after a moment until one counts, and give its time in seconds after that moment.
 * Give up after a number of looks, since a real trigger also misses what happens while the scope is busy.
 */
function scan(signal: Signal, from: Instant, span: number, { level, hysteresis }: Omit<Edge, 'slope'>, looks: number, primed: Primed, wanted: (rising: boolean) => boolean, counts: (time: number, rising: boolean) => boolean): number | null {
  const at = (t: number) => valueAt(signal, later(from, t));
  // A wiggle far below the hysteresis cannot make an edge of its own.
  const walk = new Walk(signal, from, hysteresis / 8);
  let before = 0;
  let value = at(0);
  primed.below ||= value < level - hysteresis;
  primed.above ||= value > level + hysteresis;
  for (let i = 0; i < looks && before < span; i++) {
    const t = Math.min(walk.next(), span);
    value = at(t);
    const rising = primed.below && value >= level;
    const falling = primed.above && value <= level;
    if ((rising || falling) && wanted(rising)) {
      let [low, high] = [before, t];
      for (let j = 0; j < 60 && high - low > 1e-15; j++) {
        const middle = (low + high) / 2;
        if ((at(middle) >= level) === rising) high = middle; else low = middle;
      }
      if (counts(high, rising)) return high;
    }
    if (rising) primed.below = false;
    if (falling) primed.above = false;
    if (value < level - hysteresis) primed.below = true;
    if (value > level + hysteresis) primed.above = true;
    before = t;
  }
  // The rest of the span went unseen, so the signal could be anywhere.
  if (before < span) {
    primed.below = primed.above = false;
    primed.opened = null;
  }
  return null;
}

const unprimed = (): Primed => ({ below: false, above: false, opened: null });

/** Find the first edge. A search that continues an earlier one passes the same primed object again. */
export function findEdge(signal: Signal, from: Instant, span: number, edge: Edge, looks: number, primed = unprimed()): number | null {
  const wanted = (rising: boolean) => edge.slope !== (rising ? 'Falling' : 'Rising');
  return scan(signal, from, span, edge, looks, primed, wanted, () => true);
}

/** Find the end of the first pulse that is shorter or longer than a limit. */
export function findPulse(signal: Signal, from: Instant, span: number, pulse: Pulse, looks: number, primed = unprimed()): number | null {
  return scan(signal, from, span, pulse, looks, primed, () => true, (time, rising) => {
    const here = later(from, time);
    if (rising === (pulse.polarity === 'Positive')) { primed.opened = here; return false; }
    const width = primed.opened && between(primed.opened, here);
    primed.opened = null;
    return width !== null && (pulse.when === 'Shorter' ? width < pulse.width : width > pulse.width);
  });
}

/** The lowest and highest value over one cycle of the slowest part, or of the slowest beat between two sines. */
export function extremes(signal: Signal, from: Instant): [low: number, high: number] {
  const parts = signal.sines.length + signal.runs.length;
  const looks = parts > 1 ? 6000 : Infinity;
  const walk = new Walk(signal, from);
  const tones = signal.sines.filter(({ ampl }) => ampl > 1e-9).map(({ freq }) => freq).sort((a, b) => a - b);
  const beats = tones.slice(1).map((freq, i) => freq - tones[i]!).filter((gap) => gap > 0).map((gap) => 1 / gap);
  const span = Math.max(0, ...beats, ...gridsOf(signal).map(({ period }) => (Number.isFinite(period) ? period : 0)));
  let low = valueAt(signal, from);
  let high = low;
  for (let i = 0, t = walk.next(); t <= span && Number.isFinite(t); i++, t = walk.next()) {
    if (i > looks) return reach(signal, from);
    const value = valueAt(signal, later(from, t));
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return [low, high];
}

/** The range of a signal whose fast and slow parts have nothing to do with each other. Sooner or later their peaks meet. */
function reach({ offset, sines, runs }: Signal, from: Instant): [low: number, high: number] {
  let [low, high] = [offset, offset];
  for (const { ampl } of sines) { low -= ampl; high += ampl; }
  for (const run of runs) {
    const [bottom, top] = extremes({ offset: 0, sines: [], runs: [run] }, from);
    low += bottom;
    high += top;
  }
  return [low, high];
}

/** The time after which a signal repeats, or null when its parts do not share one. */
export function periodOf(signal: Signal): number | null {
  const periods = new Set(gridsOf(signal).map(({ period }) => period));
  const [period] = periods;
  return periods.size === 1 && Number.isFinite(period) ? period! : null;
}

/** The first change of a single event after one moment and up to another. */
export function eventIn(signal: Signal, after: Instant, until: Instant): Instant | null {
  const span = between(after, until);
  const waits = gridsOf(signal).flatMap(({ period, start, at }) => {
    if (Number.isFinite(period)) return [];
    const from = between(start, after);
    const next = at.find((t) => t > from);
    return next !== undefined && next - from <= span ? [next - from] : [];
  });
  return waits.length ? later(after, Math.min(...waits)) : null;
}
