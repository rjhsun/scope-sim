import { sample, valueAt } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { between, later, phaseIn, wrap } from '../signals/time';
import type { Instant } from '../signals/time';
import { gridsOf } from './trigger';
import type { Grid } from './trigger';

/** The values at every turning point of one part. Row n covers 2ⁿ points from each place. */
interface Table {
  grid: Grid;
  low: Float64Array[];
  high: Float64Array[];
}

const known = new WeakMap<Signal, Table[]>();

function tablesOf(signal: Signal): Table[] {
  const found = known.get(signal);
  if (found) return found;
  const tables = gridsOf(signal).map((grid): Table => {
    const { at, period, start, part } = grid;
    // Two cycles in a row, so a stretch across the end of a cycle needs no special case.
    const times = Number.isFinite(period) ? [...at, ...at.map((t) => t + period)] : at;
    const values = Float64Array.from(times, (t) => valueAt(part, later(start, t)));
    const rows = (pick: (a: number, b: number) => number) => {
      const made = [values];
      for (let size = 1; 2 * size <= values.length; size *= 2) {
        const last = made.at(-1)!;
        made.push(Float64Array.from({ length: values.length - 2 * size + 1 }, (_, i) => pick(last[i]!, last[i + size]!)));
      }
      return made;
    };
    return { grid: { ...grid, at: times }, low: rows(Math.min), high: rows(Math.max) };
  });
  known.set(signal, tables);
  return tables;
}

/**
 * The lowest and highest value in each of many equal stretches of time, one after the other, and how far each stretch climbs from its start to its end.
 * Parts that share a signal add up their own extremes, which overstates parts that never peak together.
 */
export function peaks(signal: Signal, start: Instant, step: number, count: number): { low: Float64Array; high: Float64Array; climb: Float64Array } {
  const low = new Float64Array(count).fill(signal.offset);
  const high = new Float64Array(count).fill(signal.offset);
  const climb = new Float64Array(count);
  const ends = new Float64Array(count + 1);
  for (const { grid: { at, period, start: origin, part }, low: lows, high: highs } of tablesOf(signal)) {
    sample(part, start, step, ends);
    const repeats = Number.isFinite(period);
    const first = repeats ? wrap(phaseIn(start, period) - phaseIn(origin, period), period) : between(origin, start);
    const whole = repeats && step >= period;
    for (let k = 0; k < count; k++) {
      let bottom = Math.min(ends[k]!, ends[k + 1]!);
      let top = Math.max(ends[k]!, ends[k + 1]!);
      const from = repeats ? wrap(first + wrap(k * step, period), period) : first + k * step;
      const [i, j] = whole ? [0, at.length] : [after(at, from), after(at, from + step)];
      if (j > i) {
        const row = 31 - Math.clz32(j - i);
        bottom = Math.min(bottom, lows[row]![i]!, lows[row]![j - (1 << row)]!);
        top = Math.max(top, highs[row]![i]!, highs[row]![j - (1 << row)]!);
      }
      low[k]! += bottom;
      high[k]! += top;
      climb[k]! += ends[k + 1]! - ends[k]!;
    }
  }
  return { low, high, climb };
}

/** The index of the first time after a moment. */
function after(at: number[], time: number): number {
  let low = 0;
  let high = at.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (at[middle]! > time) high = middle; else low = middle + 1;
  }
  return low;
}
