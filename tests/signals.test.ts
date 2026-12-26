import { describe, expect, test } from 'vitest';
import { output, sync } from '../src/bench/generator';
import type { Generator } from '../src/bench/generator';
import { join, sample, through, valueAt } from '../src/circuit/signal';
import { noise } from '../src/signals/noise';
import { between, instant, later, phaseIn } from '../src/signals/time';
import { bits, levels, polyline, pulses, sine, steady, sum, triangle } from '../src/signals/wave';
import type { Wave } from '../src/signals/wave';

/** Read a wave without any circuit. */
const plain = (wave: Wave) => through(wave, { direct: 1, modes: [] });
const read = (wave: Wave, t: number) => valueAt(plain(wave), instant(t));

describe('time', () => {
  test('keeps far less than a picosecond after hours', () => {
    const start = instant(36000, 0.123456789);
    expect(between(start, later(start, 1e-12))).toBeCloseTo(1e-12, 16);
    // One picosecond changes a 100 MHz sine by up to 6.3e-4, and every step must show.
    const wave = plain(sine(1, 100e6));
    const steps = Array.from({ length: 10000 }, (_, k) => {
      const time = later(start, k * 1e-12);
      return Math.abs(valueAt(wave, later(time, 1e-12)) - valueAt(wave, time));
    });
    expect(Math.max(...steps)).toBeCloseTo(2 * Math.PI * 1e-4, 6);
  });

  test('stays inside the period', () => {
    for (const t of [0, 1e-9, 0.3, 1, 7.7, 12345.678]) {
      for (const period of [1e-8, 1 / 3, 1e-3, 2.5]) {
        const phase = phaseIn(instant(t), period);
        expect(phase).toBeGreaterThanOrEqual(0);
        expect(phase).toBeLessThan(period);
      }
    }
    expect(phaseIn(instant(-0.25), 1)).toBeCloseTo(0.75, 12);
  });
});

describe('waves', () => {
  test('pulses cross the middle at the given width and rise in the given time', () => {
    const wave = pulses({ period: 1e-6, width: 3e-7, low: -1, high: 3, rise: 1e-8 });
    expect(read(wave, 0)).toBeCloseTo(1, 9);
    expect(read(wave, 3e-7)).toBeCloseTo(1, 6);
    expect(read(wave, 1e-7)).toBe(3);
    expect(read(wave, 6e-7)).toBe(-1);
    // 10 and 90 percent sit half a rise time either side of the middle.
    expect(read(wave, 5e-9)).toBeCloseTo(-1 + 0.9 * 4, 6);
    expect(read(wave, 1e-6 - 5e-9)).toBeCloseTo(-1 + 0.1 * 4, 6);
  });

  test('edges that do not fit get steeper', () => {
    const wave = pulses({ period: 10e-9, width: 5e-9, low: 0, high: 1, rise: 50e-9 });
    expect(read(wave, 2.5e-9)).toBeCloseTo(1, 9);
    expect(read(wave, 7.5e-9)).toBeCloseTo(0, 9);
  });

  test('a triangle starts at zero and rises', () => {
    const wave = triangle(2, 4);
    expect([0, 1, 2, 3, 3.5].map((t) => read(wave, t))).toEqual([0, 2, 0, -2, -1]);
  });

  test('bits idle high between bursts', () => {
    const wave = bits('0110', 1e-5, 1e-8, { low: 0, high: 3.3, period: 1e-3 });
    const middles = [0, 1, 2, 3, 4, 50].map((i) => read(wave, (i + 0.5) * 1e-5));
    expect(middles).toEqual([0, 3.3, 3.3, 0, 3.3, 3.3]);
  });

  test('a single event waits for its start and then holds', () => {
    const wave = levels([[0, 0], [1e-4, 3.3], [2e-4, 0]], 1e-8, { before: 3.3, start: instant(5) });
    expect([0, 4.99, 5.00005, 5.00015, 5.0003, 500].map((t) => read(wave, t))).toEqual([3.3, 3.3, 0, 3.3, 0, 0]);
  });

  test('a jump takes no time', () => {
    const wave = polyline([[0, 0], [0.5, 0], [0.5, 1], [1, 1], [1, 0]], 2);
    expect([0.499, 0.5, 0.999, 1].map((t) => read(wave, t))).toEqual([0, 1, 1, 0]);
  });

  test('rejects points that make no sense', () => {
    expect(() => polyline([[1, 0]])).toThrow();
    expect(() => polyline([[0, 0], [2, 1], [1, 0]], 3)).toThrow();
    expect(() => levels([[0, 1], [1e-9, 0]], 1e-8)).toThrow();
  });
});

describe('generator', () => {
  const base: Generator = { shape: 'sine', freq: 1000, ampl: 2, offset: 0.5, duty: 0.2 };

  test.each(['sine', 'square', 'triangle', 'pulse'] as const)('%s spans the amplitude around the offset', (shape) => {
    const out = sample(plain(output({ ...base, shape })), instant(0), 1e-7, new Float64Array(10000));
    // The samples fall slightly beside the peaks, because the generator keeps its own time.
    expect(Math.max(...out)).toBeCloseTo(1.5, 3);
    expect(Math.min(...out)).toBeCloseTo(-0.5, 3);
  });

  test('sync rises as the output crosses its middle', () => {
    for (const shape of ['sine', 'square', 'triangle', 'pulse'] as const) {
      for (const freq of [1, 1000, 25e6]) {
        const wave = output({ ...base, shape, freq });
        const d = 0.01 / freq;
        expect(read(wave, d)).toBeGreaterThan(0.5);
        expect(read(wave, 1 / freq - d)).toBeLessThan(0.5);
        expect(read(sync({ ...base, freq }), d)).toBeGreaterThan(1.65);
      }
    }
  });
});

describe('sampling', () => {
  const wave = sum(steady(0.3), sine(0.7, 12345, 0.4), pulses({ period: 1e-6, width: 4e-7, low: 0, high: 1, rise: 1e-8 }), triangle(0.2, 3.7e-5));

  test.each([1e-10, 1e-8, 3.3e-7, 1e-3, 0.7])('a sweep with a step of %s s equals single readings', (step) => {
    const signal = join(plain(wave));
    const start = instant(3, 1.234567e-7);
    const out = sample(signal, start, step, new Float64Array(1500));
    for (let k = 0; k < out.length; k += 37) expect(out[k]).toBeCloseTo(valueAt(signal, later(start, k * step)), 4);
  });

  test('a sine just above the sample rate appears at the difference', () => {
    const rate = 1e6;
    const out = sample(plain(sine(1, rate + 1000)), instant(0), 1 / rate, new Float64Array(1000));
    for (let k = 0; k < 1000; k += 50) expect(out[k]).toBeCloseTo(Math.sin((2 * Math.PI * k) / 1000), 6);
  });
});

describe('noise', () => {
  const values = Array.from({ length: 100000 }, (_, i) => noise(7, i));
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

  test('repeats for the same seed and differs for another', () => {
    expect(noise(7, 42)).toBe(noise(7, 42));
    expect(noise(7, 42)).not.toBe(noise(8, 42));
    expect(noise(7, 42)).not.toBe(noise(7, 42 + 2 ** 33));
  });

  test('has a bell curve without a pattern', () => {
    expect(mean(values)).toBeCloseTo(0, 1);
    expect(mean(values.map((v) => v * v))).toBeCloseTo(1, 1);
    expect(mean(values.map((v) => v ** 4))).toBeGreaterThan(2.8);
    expect(mean(values.map((v) => v ** 4))).toBeLessThan(3.2);
    expect(Math.abs(mean(values.slice(1).map((v, i) => v * values[i]!)))).toBeLessThan(0.02);
  });
});
