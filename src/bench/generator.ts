import { pulses, sine, steady, sum, triangle } from '../signals/wave';
import type { Wave } from '../signals/wave';

export interface Generator {
  shape: 'sine' | 'square' | 'triangle' | 'pulse';
  freq: number;
  /** Peak to peak, into an open output. */
  ampl: number;
  offset: number;
  /** Part of the period that a pulse stays high. */
  duty: number;
}

/** Resistance of both outputs, in ohms. */
export const OUTPUT_RESISTANCE = 50;

/** The generator keeps its own time, slightly fast against the scope. */
const PACE = 1 + 20e-6;

const riseFor = (fastest: number, freq: number): number => Math.min(fastest, 0.1 / freq);

export function output({ shape, freq: set, ampl, offset, duty }: Generator): Wave {
  const freq = set * PACE;
  const period = 1 / freq;
  const half = ampl / 2;
  const square = (part: number) => pulses({ period, width: part * period, low: -half, high: half, rise: riseFor(10e-9, freq) });
  const wave = {
    sine: () => sine(half, freq),
    square: () => square(0.5),
    triangle: () => triangle(half, period),
    pulse: () => square(duty),
  }[shape]();
  return sum(steady(offset), wave);
}

/** A 3.3 V square wave that rises as the output crosses its middle upward. */
export function sync({ freq: set }: Generator): Wave {
  const freq = set * PACE;
  return pulses({ period: 1 / freq, width: 0.5 / freq, low: 0, high: 3.3, rise: riseFor(5e-9, freq) });
}
