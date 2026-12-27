import { describe, expect, test } from 'vitest';
import { join, through, valueAt } from '../src/circuit/signal';
import { peaks } from '../src/scope/peaks';
import { Scope } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { instant, later } from '../src/signals/time';
import { levels, pulses, sine, steady } from '../src/signals/wave';
import { Lab, at, plain, range, smooth } from './lab';

const none = plain(steady(0));

describe('peak detect', () => {
  test('agrees with dense samples', () => {
    const start = instant(100, 0.1234567);
    const signals = {
      sine: plain(sine(1, 1234)),
      pulse: through(pulses({ period: 1e-5, width: 1e-7, low: 0, high: 3, rise: 1e-8 }), smooth(2e-8)),
      event: plain(levels([[0, 0], [2e-5, 3]], 1e-7, { before: 3, start: later(start, 3e-5) })),
    };
    for (const signal of Object.values(signals)) {
      for (const step of [1e-6, 7e-6, 3.3e-5]) {
        const { low, high } = peaks(signal, start, step, 40);
        for (let k = 0; k < 40; k++) {
          const dense = Array.from({ length: 400 }, (_, i) => valueAt(signal, later(start, (k + i / 399) * step)));
          expect(low[k]!).toBeLessThanOrEqual(Math.min(...dense) + 0.01);
          expect(high[k]!).toBeGreaterThanOrEqual(Math.max(...dense) - 0.01);
          expect(high[k]! - low[k]!).toBeLessThanOrEqual(Math.max(...dense) - Math.min(...dense) + 0.12);
        }
      }
    }
  });

  test('shows a glitch that falls between two samples', () => {
    // 40 ns wide, once in 10 ms. The samples lie 1 µs apart.
    const glitch = plain(pulses({ period: 1e-2, width: 4e-8, low: 0, high: 3, rise: 4e-9 }));
    const look = (mode: Settings['acquire']['mode']) => {
      const lab = new Lab(glitch, (s) => { s.tdiv = 1e-2; s.acquire.mode = mode; s.trigger.level = 5; });
      lab.run(0.5, 5);
      return range(lab.traces[0]!);
    };
    expect(look('Sample')).toBeLessThan(0.3);
    expect(look('Peak detect')).toBeGreaterThan(2.9);
  });
});

describe('peak detect at each rate', () => {
  const square = plain(levels([[0, 3], [5e-7, 0]], 5e-9, { period: 1e-6 }));
  const width = plain(levels([[0, 3], [1.75e-5, 0]], 5e-9, { period: 5e-5 }));
  test('keeps the time readings of fast edges', () => {
    for (const [signal, period, high] of [[square, 1e-6, 5e-7], [width, 5e-5, 1.75e-5]] as const) {
      const lab = new Lab(signal, (s) => {
        Object.assign(s, { tdiv: 1e-4, measures: [{ type: 'Period', source: 0, to: null }, { type: '+ Width', source: 0, to: null }] });
        s.acquire.mode = 'Peak detect'; s.trigger.level = 1.5;
      });
      const [seen, wide] = lab.run(0.5).readings.map(({ value }) => value);
      expect(seen! / period).toBeCloseTo(1, 2);
      // The samples lie 10 ns apart.
      expect(Math.abs(wide! - high)).toBeLessThan(2.5e-8);
    }
  });
  test('changes nothing while the memory keeps every sample', () => {
    const roughness = (mode: Settings['acquire']['mode']) => {
      const lab = new Lab(plain(sine(2, 2e7)), (s) => { s.tdiv = 1e-8; s.channels[1]!.on = true; s.acquire.mode = mode; });
      lab.run(0.2);
      const { low } = lab.traces.findLast(({ channel }) => channel === 0)!;
      return low.reduce((sum, value, i) => (i > 1 ? sum + Math.abs(value - 2 * low[i - 1]! + low[i - 2]!) : 0), 0);
    };
    expect(roughness('Peak detect')).toBeLessThan(1.3 * roughness('Sample'));
  });
});

describe('average', () => {
  test('an alias averages away', () => {
    const alias = (mode: Settings['acquire']['mode']) => {
      const lab = new Lab(plain(sine(2, 1e7 + 283)), (s) => { s.tdiv = 1e-3; s.acquire = { mode, count: 64 }; });
      lab.run(4);
      return range(lab.traces[0]!);
    };
    expect(alias('Sample')).toBeGreaterThan(3.9);
    expect(alias('Average')).toBeLessThan(1);
  });

  const spread = (trace: { low: Float32Array }) => {
    const values = [...trace.low];
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  };

  test('takes the noise out and keeps the signal', () => {
    const quiet = new Lab(none, (s) => { s.channels[0]!.scale = 2e-3; s.tdiv = 1e-7; s.acquire = { mode: 'Average', count: 64 }; });
    const loud = new Lab(none, (s) => { s.channels[0]!.scale = 2e-3; s.tdiv = 1e-7; });
    quiet.run(4);
    loud.run(1);
    expect(spread(quiet.traces[0]!)).toBeLessThan(spread(loud.traces[0]!) / 4);

    const lab = new Lab(plain(sine(2, 1000)), (s) => { s.acquire = { mode: 'Average', count: 16 }; });
    lab.run(0.5);
    expect(lab.traces).toHaveLength(1);
    expect(range(lab.traces[0]!)).toBeCloseTo(4, 1);
    // It follows a new scale at once instead of mixing old and new sweeps.
    lab.change((s) => { s.channels[0]!.scale = 2; });
    lab.run(0.2);
    expect(range(lab.traces[0]!)).toBeCloseTo(2, 1);
    lab.scope.press('stop');
    lab.run(0.1);
    lab.change((s) => { s.tdiv = 2e-5; });
    lab.run(0.1);
    expect(at(lab.traces[0]!, 0.75)).toBeCloseTo(Math.sin(2 * Math.PI * 0.05), 1);
  });

  test('a signal that is not tied to the trigger averages away', () => {
    const lab = new Lab(join(plain(sine(2, 1000)), plain(sine(1, 34567.8))), (s) => { s.trigger.coupling = 'HF reject'; s.acquire = { mode: 'Average', count: 64 }; });
    lab.run(1);
    expect(range(lab.traces[0]!)).toBeLessThan(4.6);
  });
});

describe('math', () => {
  const look = (change: (settings: Settings) => void) => {
    const settings = defaults();
    settings.math.op = 'A − B';
    change(settings);
    const start = instant(100);
    const scope = new Scope(settings, [plain(sine(2, 1000)), plain(sine(1.5, 1000)), none, none, none], start);
    let frame = scope.frame(start);
    for (let i = 1; i <= 4; i++) frame = scope.frame(later(start, i / 4));
    return { scope, settings, frame, start, math: frame.traces!.find(({ channel }) => channel === 4) };
  };

  test.each([['A + B', 1.75], ['A − B', 0.25], ['A × B', 1.5]] as const)('%s', (op, height) => {
    // Both sines peak a quarter of a cycle after the trigger.
    const { math } = look((s) => { s.math.op = op; s.math.scale = 2; s.math.pos = -1; });
    expect(at(math!, 0.75) + 1).toBeCloseTo(height, 1);
  });

  test('takes samples of a source whose trace is off', () => {
    const { frame, scope, settings, start } = look(() => {});
    expect(frame.mathless).toBe(false);
    expect(frame.traces!.some(({ channel }) => channel === 1)).toBe(false);
    expect(frame.rate).toBe(1e8);
    // A stopped record cannot supply a source that it never took.
    scope.press('stop');
    scope.set({ ...settings, math: { ...settings.math, b: 2 } }, [none, none, none, none, none]);
    expect(scope.frame(later(start, 2)).mathless).toBe(true);
  });

  test('uses the volts that the screen shows', () => {
    const { math } = look((s) => { s.channels[0]!.ratio = 10; s.math.scale = 10; });
    expect(at(math!, 0.75)).toBeCloseTo(1.85, 1);
  });
});
