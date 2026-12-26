import { add, divide, exp, expMinusOne, magnitude, multiply, real, scale, tau } from './complex';
import type { Complex } from './complex';
import { gainAt } from './network';
import type { Response } from './network';
import { between, phaseIn, wrap } from '../signals/time';
import type { Instant } from '../signals/time';
import type { Lines, Sine, Wave } from '../signals/wave';

/**
 * Straight segments after a circuit, in steady state. In segment i, a time t after its start gives
 * base[i] + rate[i] · t + the real part of Σ start · exp(pole · t), with one term for each mode.
 */
interface Run {
  lines: Lines;
  /** The value before a single event. */
  rest: number;
  base: Float64Array;
  rate: Float64Array;
  poles: Complex[];
  startRe: Float64Array;
  startIm: Float64Array;
}

/** A voltage that can be read at any time without stepping through the time before it. */
export interface Signal {
  offset: number;
  sines: Sine[];
  runs: Run[];
}

/** (exp(z) − 1) / z */
function phi1(z: Complex): Complex {
  return magnitude(z) < 1e-8 ? { re: 1 + z.re / 2, im: z.im / 2 } : divide(expMinusOne(z), z);
}

/** (exp(z) − 1 − z) / z² */
function phi2(z: Complex): Complex {
  if (magnitude(z) > 0.5) return divide(add(phi1(z), real(-1)), z);
  let term = real(0.5);
  let total = term;
  for (let k = 3; k < 18; k++) {
    term = scale(multiply(term, z), 1 / k);
    total = add(total, term);
  }
  return total;
}

function run(lines: Lines, { direct, modes }: Response): Run {
  const { period, before, at, value, slope } = lines;
  const count = at.length;
  const single = !Number.isFinite(period);
  const base = Float64Array.from(value, (v) => direct * v);
  const rate = Float64Array.from(slope, (v) => direct * v);
  const startRe = new Float64Array(count * modes.length);
  const startIm = new Float64Array(count * modes.length);
  let rest = direct * before;

  modes.forEach(({ pole, residue }, m) => {
    // The mode follows x′ = pole · x + input. Its mirror image doubles the real part.
    const weight = scale(residue, pole.im === 0 ? 1 : 2);
    const inverse = divide(real(1), pole);
    const pass = (from: Complex, keep: boolean): Complex => {
      let x = from;
      for (let i = 0; i < count; i++) {
        const [a, b] = [value[i]!, slope[i]!];
        if (keep) {
          const flat = multiply(inverse, add(real(a), scale(inverse, b)));
          const part = multiply(weight, add(x, flat));
          startRe[i * modes.length + m] = part.re;
          startIm[i * modes.length + m] = part.im;
          base[i]! -= multiply(weight, flat).re;
          rate[i]! -= b * multiply(weight, inverse).re;
        }
        const length = (at[i + 1] ?? period) - at[i]!;
        if (!Number.isFinite(length)) break;
        const z = scale(pole, length);
        x = add(multiply(exp(z), x), add(scale(phi1(z), a * length), scale(phi2(z), b * length * length)));
      }
      return x;
    };
    if (single) {
      const settled = scale(inverse, -before);
      rest += multiply(weight, settled).re;
      pass(settled, true);
    } else {
      // One cycle from zero shows where a repeating state must start.
      const end = pass(real(0), false);
      pass(divide(end, scale(expMinusOne(scale(pole, period)), -1)), true);
    }
  });
  return { lines, rest, base, rate, poles: modes.map(({ pole }) => pole), startRe, startIm };
}

/** Send a wave through a circuit and wait until it has settled. */
export function through(wave: Wave, response: Response): Signal {
  return {
    offset: wave.offset * gainAt(response, 0).re,
    sines: wave.sines.map(({ ampl, freq, phase }) => {
      const gain = gainAt(response, freq);
      return { ampl: ampl * magnitude(gain), freq, phase: phase + Math.atan2(gain.im, gain.re) };
    }),
    runs: wave.lines.map((lines) => run(lines, response)),
  };
}

export function join(...signals: Signal[]): Signal {
  return {
    offset: signals.reduce((total, { offset }) => total + offset, 0),
    sines: signals.flatMap(({ sines }) => sines),
    runs: signals.flatMap(({ runs }) => runs),
  };
}

/** A signal upside down. */
export function inverted({ offset, sines, runs }: Signal): Signal {
  const flip = (values: Float64Array) => values.map((value) => -value);
  return {
    offset: -offset,
    sines: sines.map((each) => ({ ...each, phase: each.phase + Math.PI })),
    runs: runs.map((each) => ({
      ...each, rest: -each.rest, base: flip(each.base), rate: flip(each.rate), startRe: flip(each.startRe), startIm: flip(each.startIm),
    })),
  };
}

/** Add up what every source of a circuit contributes. */
export function drive(responses: Map<string, Response>, waves: Record<string, Wave>): Signal {
  return join(...Object.entries(waves).map(([name, wave]) => {
    const response = responses.get(name);
    if (!response) throw new Error(`There is no source ${name}.`);
    return through(wave, response);
  }));
}

/** Repeated multiplication starts afresh this often, so rounding never builds up. */
const BLOCK = 256;
/** A term below this many volts no longer shows. */
const GONE = 1e-13;

/** Read evenly spaced values, step seconds apart, into out. */
export function sample(signal: Signal, start: Instant, step: number, out: Float64Array): Float64Array {
  out.fill(signal.offset);
  for (const { ampl, freq, phase } of signal.sines) addSine(ampl, freq, phase, start, step, out);
  for (const each of signal.runs) addRun(each, start, step, out);
  return out;
}

const one = new Float64Array(1);
export const valueAt = (signal: Signal, time: Instant): number => sample(signal, time, 0, one)[0]!;

function addSine(ampl: number, freq: number, phase: number, start: Instant, step: number, out: Float64Array): void {
  const period = 1 / freq;
  const first = phaseIn(start, period);
  const turn = tau * (wrap(step, period) / period);
  const [turnCos, turnSin] = [Math.cos(turn), Math.sin(turn)];
  for (let from = 0; from < out.length; from += BLOCK) {
    const angle = tau * (wrap(first + wrap(from * step, period), period) / period) + phase;
    let re = ampl * Math.cos(angle);
    let im = ampl * Math.sin(angle);
    for (let k = from, end = Math.min(from + BLOCK, out.length); k < end; k++) {
      out[k]! += im;
      const next = re * turnCos - im * turnSin;
      im = re * turnSin + im * turnCos;
      re = next;
    }
  }
}

function addRun({ lines, rest, base, rate, poles, startRe, startIm }: Run, start: Instant, step: number, out: Float64Array): void {
  const { at, period } = lines;
  const single = !Number.isFinite(period);
  const first = single ? between(lines.start, start) : wrap(phaseIn(start, period) - phaseIn(lines.start, period), period);
  const samples = out.length;
  const modes = poles.length;
  const stride = wrap(step, period);
  let segment = 0;
  let t = first;
  let lone = false;
  for (let k = 0; k < samples;) {
    // Where every sample falls into another segment, steps are cheaper than a remainder. Start afresh now and then.
    if (single || !lone || k % BLOCK === 0) t = single ? first + k * step : wrap(first + wrap(k * step, period), period);
    else { t += stride; if (t >= period) t -= period; }
    if (t < 0) {
      const count = step > 0 ? Math.min(samples - k, Math.ceil(-t / step)) : samples - k;
      for (const end = k + Math.max(1, count); k < end; k++) out[k]! += rest;
      continue;
    }
    let begin = at[segment]!;
    let end = segment + 1 < at.length ? at[segment + 1]! : period;
    if (begin > t || end <= t) {
      segment = find(at, t);
      begin = at[segment]!;
      end = segment + 1 < at.length ? at[segment + 1]! : period;
    }
    const inside = t - begin;
    const count = step > 0 ? Math.min(samples - k, Math.max(1, Math.ceil((end - t) / step))) : samples - k;
    const level = base[segment]!;
    const tilt = rate[segment]!;
    lone = count === 1;
    if (lone) {
      let value = level + tilt * inside;
      for (let m = 0; m < modes; m++) {
        const { re, im } = poles[m]!;
        // Far less than a femtovolt is left by then.
        if (re * inside < -60) continue;
        const fade = Math.exp(re * inside);
        const from = segment * modes + m;
        value += im === 0 ? startRe[from]! * fade : fade * (startRe[from]! * Math.cos(im * inside) - startIm[from]! * Math.sin(im * inside));
      }
      out[k]! += value;
      k++;
      continue;
    }
    for (let j = 0; j < count; j++) out[k + j]! += level + tilt * (inside + j * step);

    for (let m = 0; m < modes; m++) {
      const { re: pr, im: pi } = poles[m]!;
      const [sr, si] = [startRe[segment * modes + m]!, startIm[segment * modes + m]!];
      const size = Math.abs(sr) + Math.abs(si);
      const keep = Math.exp(pr * step);
      const [turnCos, turnSin] = pi === 0 ? [keep, 0] : [keep * Math.cos(pi * step), keep * Math.sin(pi * step)];
      for (let from = 0; from < count; from += BLOCK) {
        const time = inside + from * step;
        const fade = Math.exp(pr * time);
        if (size * fade < GONE) break;
        const end = k + Math.min(from + BLOCK, count);
        if (pi === 0) {
          let x = sr * fade;
          for (let i = k + from; i < end; i++) { out[i]! += x; x *= keep; }
        } else {
          const [c, s] = [fade * Math.cos(pi * time), fade * Math.sin(pi * time)];
          let re = sr * c - si * s;
          let im = sr * s + si * c;
          for (let i = k + from; i < end; i++) {
            out[i]! += re;
            const next = re * turnCos - im * turnSin;
            im = re * turnSin + im * turnCos;
            re = next;
          }
        }
      }
    }
    k += count;
  }
}

/** The last segment that starts at or before a time. */
function find(at: number[], time: number): number {
  let low = 0;
  let high = at.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (at[middle]! <= time) low = middle; else high = middle - 1;
  }
  return low;
}
