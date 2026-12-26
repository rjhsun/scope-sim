import { describe, expect, test } from 'vitest';
import { defaults, sampleRate } from '../src/scope/settings';
import { instant } from '../src/signals/time';
import { bits, levels, pulses, sine } from '../src/signals/wave';
import { Lab, at, plain, range } from './lab';

describe('modes', () => {
  const wave = plain(sine(2, 1000));

  test('Auto sweeps without a trigger, and Normal keeps the last trace', () => {
    const lab = new Lab(wave, (s) => { s.memory = 1e4; });
    lab.run(1);
    expect(lab.frame.state).toBe('Triggered');
    lab.change((s) => { s.trigger.level = 3; });
    lab.run(1);
    expect(lab.frame.state).toBe('Auto');
    const drift = new Set<number>();
    for (let i = 0; i < 10; i++) { lab.run(0.1); drift.add(Math.round(at(lab.traces[0]!, 0.5) * 10)); }
    expect(drift.size).toBeGreaterThan(4);

    lab.change((s) => { s.trigger.level = 0; });
    lab.run(1);
    lab.change((s) => { s.trigger.mode = 'Normal'; s.trigger.level = 3; });
    lab.run(1);
    expect(lab.frame.state).toBe('Wait');
    const kept = lab.traces;
    expect(kept.length).toBeGreaterThan(0);
    lab.run(1);
    expect(lab.traces).toBe(kept);
  });

  test('Force makes one sweep, and only while running', () => {
    const lab = new Lab(wave, (s) => { s.trigger.level = 3; s.trigger.mode = 'Normal'; });
    lab.run(1);
    expect(lab.traces).toHaveLength(0);
    lab.scope.press('force');
    lab.run(0.1);
    expect(lab.traces).toHaveLength(1);

    lab.scope.press('stop');
    lab.scope.press('force');
    lab.scope.press('single');
    expect(lab.run(1).state).toBe('Wait');
    lab.scope.press('force');
    expect(lab.run(0.1).mode).toBe('stop');
  });

  test('Clear empties the screen, and only a running scope fills it again', () => {
    const lab = new Lab(wave, (s) => { s.trigger.mode = 'Normal'; });
    lab.run(1);
    lab.change((s) => { s.trigger.level = 3; });
    lab.run(1);
    expect(lab.traces.length).toBeGreaterThan(0);
    lab.scope.press('clear');
    expect(lab.run(1).state).toBe('Wait');
    expect(lab.traces).toHaveLength(0);
    lab.change((s) => { s.trigger.level = 0; });
    lab.run(1);
    expect(lab.traces.length).toBeGreaterThan(0);
    lab.scope.press('stop');
    lab.scope.press('clear');
    expect(lab.run(1).mode).toBe('stop');
    expect(lab.traces).toHaveLength(0);
  });

  test('Single catches one event that happens once', () => {
    const press = instant(103, 0.4567);
    const bounce = levels([[0, 0], [1.1e-4, 3.3], [1.8e-4, 0], [4.2e-4, 3.3], [5e-4, 0]], 1e-7, { before: 3.3, start: press });
    const lab = new Lab(plain(bounce), (s) => { s.trigger.level = 1.5; s.trigger.slope = 'Falling'; s.trigger.mode = 'Normal'; });
    lab.scope.press('single');
    expect(lab.run(2).state).toBe('Wait');
    expect(lab.traces).toHaveLength(0);
    expect(lab.run(3).state).toBe('Stop');
    const [trace] = lab.traces;
    expect(at(trace!, 0.45)).toBeCloseTo(3.3, 0);
    expect(at(trace!, 0.55)).toBeCloseTo(0, 0);
    expect(at(trace!, 0.5 + 0.14)).toBeCloseTo(3.3, 0);
    expect(at(trace!, 0.5 + 0.3)).toBeCloseTo(0, 0);
  });

  test('a slow sweep takes its real time', () => {
    const lab = new Lab(plain(sine(2, 5)), (s) => { s.tdiv = 0.1; s.trigger.mode = 'Normal'; });
    // Half a second fills the part before the trigger and half a second the part after it.
    lab.run(0.9);
    expect(lab.traces).toHaveLength(0);
    lab.run(0.4);
    expect(lab.traces).toHaveLength(1);
  });

  test('50 percent finds the middle', () => {
    const lab = new Lab(plain(pulses({ period: 1e-5, width: 2e-6, low: 0.4, high: 3, rise: 1e-8 })));
    lab.scope.press('middle');
    expect(lab.run(0.03).middle).toBeCloseTo(1.7, 6);
    expect(lab.run(0.03).middle).toBeUndefined();
  });

  test('holdoff steadies a burst', () => {
    const burst = plain(bits('01010011010110010101', 1e-5, 1e-8, { low: 0, high: 3.3, period: 1e-3 }));
    const look = (holdoff: number) => {
      const lab = new Lab(burst, (s) => { s.tdiv = 1e-5; s.memory = 1e4; Object.assign(s.trigger, { level: 1.5, slope: 'Falling', holdoff }); });
      lab.run(1);
      const seen = new Set<string>();
      for (let i = 0; i < 30; i++) {
        lab.run(0.04);
        for (const trace of lab.traces) seen.add([0.55, 0.65, 0.75, 0.85, 0.95].map((x) => (at(trace, x) > 1.5 ? 1 : 0)).join(''));
      }
      return seen;
    };
    expect(look(6e-8).size).toBeGreaterThan(1);
    expect([...look(5e-4)]).toEqual(['01010']);
  });
});

describe('sampling', () => {
  test('the rate falls with channels and with slow time scales', () => {
    const settings = defaults();
    settings.tdiv = 1e-6;
    expect(sampleRate(settings)).toBe(1e9);
    settings.channels[1]!.on = true;
    expect(sampleRate(settings)).toBe(5e8);
    settings.channels[2]!.on = true;
    expect(sampleRate(settings)).toBe(2.5e8);
    settings.tdiv = 1e-2;
    expect(sampleRate(settings)).toBeCloseTo(1e6, 3);
  });

  test('a fast sine turns into a slow one when the rate is too low', () => {
    // 1 MSa/s sees 1.0001 MHz as 100 Hz. The analog trigger still works.
    const lab = new Lab(plain(sine(2, 1000100)), (s) => { s.tdiv = 1e-2; s.trigger.mode = 'Normal'; });
    lab.run(2);
    lab.scope.press('stop');
    lab.run(0.1);
    lab.change((s) => { s.tdiv = 1e-3; });
    lab.run(0.1);
    const [trace] = lab.traces;
    let crossings = 0;
    const values = Array.from({ length: 200 }, (_, i) => at(trace!, i / 200));
    for (let i = 1; i < 200; i++) if (values[i - 1]! < 0 && values[i]! >= 0) crossings++;
    expect(range(trace!)).toBeCloseTo(4, 0);
    expect(crossings).toBe(1);
  });

  test('sin(x)/x keeps the height of a sine with few samples per cycle', () => {
    const lab = new Lab(plain(sine(2, 80e6)), (s) => { s.tdiv = 5e-9; s.channels[2]!.on = s.channels[3]!.on = true; });
    lab.run(1);
    expect(range(lab.traces[0]!)).toBeGreaterThan(3.8);
    expect(range(lab.traces[0]!)).toBeLessThan(4.4);
  });

  test('a trace beyond the converter range comes out flat', () => {
    const lab = new Lab(plain(sine(2, 1000)), (s) => { s.channels[0]!.scale = 0.2; });
    lab.run(1);
    lab.scope.press('stop');
    lab.change((s) => { s.channels[0]!.scale = 1; });
    lab.run(0.1);
    expect(range(lab.traces[0]!)).toBeCloseTo((255 / 25) * 0.2, 1);
  });

  test('a new probe ratio leaves the trace alone', () => {
    const lab = new Lab(plain(sine(2, 1000)));
    lab.run(1);
    lab.scope.press('stop');
    lab.run(0.1);
    const before = [...lab.traces[0]!.low];
    lab.change((s) => { s.channels[0]!.ratio = 10; });
    lab.run(0.1);
    expect([...lab.traces[0]!.low]).toEqual(before);
  });
});
