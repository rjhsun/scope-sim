import { describe, expect, test } from 'vitest';
import { valueAt } from '../src/circuit/signal';
import { si, step125 } from '../src/number';
import { extremes, findEdge, periodOf } from '../src/scope/trigger';
import { instant, later } from '../src/signals/time';
import { pulses, sine, steady, sum, triangle } from '../src/signals/wave';
import { plain } from './lab';

describe('numbers', () => {
  test('SI prefixes and the 1, 2, 5 sequence', () => {
    expect([1500, 0.0123, -2e-9, 0, 999.9e-6].map((v) => si(v, 'V'))).toEqual(['1.50 kV', '12.3 mV', '−2.00 nV', '0 V', '1.00 mV']);
    let value = 5e-9;
    const seen = [value];
    while (value < 5e-8) seen.push(value = step125(value, 1));
    expect(seen).toEqual([5e-9, 1e-8, 2e-8, 5e-8]);
    expect(step125(3e-3, -1)).toBe(2e-3);
  });
});

describe('edge search', () => {
  const edge = { slope: 'Rising', level: 0, hysteresis: 0.05 } as const;

  test('finds the exact crossing of a sine', () => {
    const signal = plain(sine(1, 1234));
    const start = instant(7, 1e-4);
    const found = findEdge(signal, start, 0.01, { ...edge, level: 0.5 }, 1000)!;
    expect(valueAt(signal, later(start, found))).toBeCloseTo(0.5, 9);
    expect(valueAt(signal, later(start, found + 1e-6))).toBeGreaterThan(0.5);
    expect(valueAt(signal, later(start, found - 1e-6))).toBeLessThan(0.5);
    const falling = findEdge(signal, start, 0.01, { ...edge, slope: 'Falling', level: 0.5 }, 1000)!;
    expect(valueAt(signal, later(start, falling + 1e-6))).toBeLessThan(0.5);
  });

  test('finds a fast edge in a slow wave with few looks', () => {
    const signal = plain(pulses({ period: 1, width: 0.5, low: -1, high: 1, rise: 1e-8 }));
    expect(findEdge(signal, instant(3, 0.2), 2, edge, 50)).toBeCloseTo(0.8, 9);
  });

  test('ignores a level that the signal does not reach', () => {
    expect(findEdge(plain(sine(1, 1000)), instant(1), 0.1, { ...edge, level: 1.01 }, 5000)).toBeNull();
    // It touches the level but never moves far enough away from it.
    expect(findEdge(plain(sine(0.04, 1000)), instant(1), 0.1, edge, 5000)).toBeNull();
  });

  test('continues where an earlier search stopped', () => {
    const signal = plain(sine(1, 5));
    const primed = { below: false, above: false, opened: null };
    // The first search ends just before the edge, and the second one starts there.
    expect(findEdge(signal, instant(0.1), 0.0999, edge, 1000, primed)).toBeNull();
    expect(findEdge(signal, instant(0.1999), 0.01, edge, 1000)).toBeNull();
    expect(findEdge(signal, instant(0.1999), 0.01, edge, 1000, primed)).toBeCloseTo(1e-4, 9);
  });

  test('extremes of a slow signal with a fast one on top', () => {
    const [low, high] = extremes(plain(sum(sine(2, 60), sine(0.5, 1e6), pulses({ period: 1e-7, width: 5e-8, low: 0, high: 1, rise: 2e-9 }))), instant(3));
    expect(low).toBeCloseTo(-2.5, 6);
    expect(high).toBeCloseTo(3.5, 6);
  });

  test('extremes and periods', () => {
    const [low, high] = extremes(plain(sum(steady(2), triangle(0.7, 1e-4))), instant(5));
    expect([low, high]).toEqual([expect.closeTo(1.3, 6), expect.closeTo(2.7, 6)]);
    expect(periodOf(plain(triangle(1, 1e-4)))).toBe(1e-4);
    expect(periodOf(plain(sum(sine(1, 20000), sine(1, 26000))))).toBeNull();
  });
});
