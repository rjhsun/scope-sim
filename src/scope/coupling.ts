import { add, divide, exp, magnitude, multiply, real, scale, tau } from '../circuit/complex';
import type { Signal } from '../circuit/signal';
import type { Trigger } from './settings';

/** Corner frequency of both trigger filters, in hertz. */
export const CORNER = 50e3;

const known = new WeakMap<Signal, Map<string, Signal>>();

/** What the trigger comparator sees. HF reject is a low pass filter and LF reject a high pass filter. */
export function couple(signal: Signal, coupling: Trigger['coupling']): Signal {
  if (coupling === 'DC') return signal;
  const made = known.get(signal) ?? new Map<string, Signal>();
  known.set(signal, made);
  let result = made.get(coupling);
  if (!result) made.set(coupling, result = coupling === 'HF reject' ? filter(signal, 0, 1) : filter(signal, 1, -1));
  return result;
}

/** Mix a signal with its low passed copy, in steady state. */
function filter(signal: Signal, plain: number, low: number): Signal {
  const rate = tau * CORNER;
  const gainAt = (s: { re: number; im: number }) => add(real(plain), scale(divide(real(rate), add(s, real(rate))), low));
  return {
    offset: signal.offset * (plain + low),
    sines: signal.sines.map(({ ampl, freq, phase }) => {
      const gain = gainAt({ re: 0, im: tau * freq });
      return { ampl: ampl * magnitude(gain), freq, phase: phase + Math.atan2(gain.im, gain.re) };
    }),
    runs: signal.runs.map((run) => {
      const { lines: { at, period }, poles } = run;
      const [count, old, modes] = [at.length, poles.length, poles.length + 1];
      const startRe = new Float64Array(count * modes);
      const startIm = new Float64Array(count * modes);
      const lengthOf = (i: number) => (at[i + 1] ?? period) - at[i]!;

      // The low pass output follows each segment, plus a decay that keeps it free of jumps.
      const begin = new Float64Array(count);
      const end = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        const length = lengthOf(i);
        begin[i] = run.base[i]! - run.rate[i]! / rate;
        end[i] = begin[i]! + (Number.isFinite(length) ? run.rate[i]! * length : 0);
        poles.forEach((pole, m) => {
          const start = { re: run.startRe[i * old + m]!, im: run.startIm[i * old + m]! };
          const slow = multiply(start, divide(real(rate), add(pole, real(rate))));
          begin[i]! += slow.re;
          if (Number.isFinite(length)) end[i]! += multiply(slow, exp(scale(pole, length))).re;
          startRe[i * modes + m] = plain * start.re + low * slow.re;
          startIm[i * modes + m] = plain * start.im + low * slow.im;
        });
      }
      const pass = (first: number, keep: boolean): number => {
        let decay = first;
        for (let i = 0; i < count; i++) {
          if (keep) startRe[i * modes + old] = low * decay;
          const length = lengthOf(i);
          if (!Number.isFinite(length)) break;
          decay = decay * Math.exp(-rate * length) + end[i]! - begin[(i + 1) % count]!;
        }
        return decay;
      };
      // One cycle from zero shows where a repeating decay must start.
      pass(Number.isFinite(period) ? pass(0, false) / -Math.expm1(-rate * period) : run.rest - begin[0]!, true);

      return {
        lines: run.lines,
        rest: run.rest * (plain + low),
        base: run.base.map((value, i) => plain * value + low * (value - run.rate[i]! / rate)),
        rate: run.rate.map((value) => (plain + low) * value),
        poles: [...poles, real(-rate)],
        startRe,
        startIm,
      };
    }),
  };
}
