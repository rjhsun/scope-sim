import { describe, expect, test } from 'vitest';
import type { Generator } from '../src/bench/generator';
import { inputsFor } from '../src/bench/inputs';
import { defaults, sampleRate } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { Lab, at, range, wired } from './lab';

describe('a generator sine', () => {
  const generator: Generator = { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 };
  const setup = (freq: number, tdiv: number, change: (settings: Settings) => void = () => {}) => {
    const settings = defaults();
    settings.tdiv = tdiv;
    settings.channels[0]!.scale = 0.05;
    return new Lab(inputsFor(wired({ ...generator, freq }), settings.channels)[0]!, (own) => { Object.assign(own, settings); change(own); });
  };

  test.each([[25e6, 5e-9], [25e6, 1e-7], [1e6, 2e-7], [1e4, 5e-5], [1000, 1e-4], [1000, 5e-3], [50, 1e-2], [5, 0.1]])('%s Hz locks at %s s per division', (freq, tdiv) => {
    const lab = setup(freq, tdiv, (s) => { s.trigger.level = 0.03; });
    const enough = Math.max(0.2, 25 * tdiv);
    lab.run(2 * enough);
    expect(lab.frame.state).toBe('Triggered');
    for (let i = 0; i < 6; i++) {
      lab.run(enough);
      for (const trace of lab.traces) {
        // The trigger point stays at the center of the screen at the trigger level, within one sample and some noise.
        const slope = (2 * Math.PI * freq * 0.1) / 0.05 / sampleRate(lab.settings);
        if (!trace.high) expect(Math.abs(at(trace, 0.5) - 0.6)).toBeLessThan(0.15 + slope);
      }
    }
  });

  test('stops, and then rescales without a new capture', () => {
    const lab = setup(1000, 1e-4);
    lab.run(1);
    lab.scope.press('stop');
    expect(lab.run(0.1).state).toBe('Stop');
    const before = lab.traces;
    expect(before).toHaveLength(1);
    expect(range(before[0]!)).toBeCloseTo(4, 0);
    lab.run(1);
    expect(lab.traces).toBe(before);

    // Twice the scale halves the height. The rate stays, since the samples are the same.
    lab.change((s) => { s.channels[0]!.scale = 0.1; });
    lab.run(0.1);
    expect(range(lab.traces[0]!)).toBeCloseTo(2, 0);
    lab.change((s) => { s.tdiv = 2e-5; });
    expect(lab.run(0.1).rate).toBeCloseTo(100e6, -3);
    expect(at(lab.traces[0]!, 0.5)).toBeCloseTo(0, 0);
    // One tenth of a division on the old screen is half a division on this one.
    expect(at(lab.traces[0]!, 0.75)).toBeCloseTo(Math.sin(2 * Math.PI * 1000 * 5e-5), 0);

    // The record is one screen long, so a slower time scale leaves both sides blank.
    lab.change((s) => { s.tdiv = 2e-4; });
    lab.run(0.1);
    expect(lab.traces[0]!.from).toBeCloseTo(0.25, 2);
    expect(lab.traces[0]!.from + lab.traces[0]!.step * lab.traces[0]!.low.length).toBeCloseTo(0.75, 2);
    lab.change((s) => { s.delay = 5e-3; });
    lab.run(0.1);
    expect(lab.traces).toHaveLength(0);
  });

  test('a stopped trace returns to exactly the same picture', () => {
    const lab = setup(1000, 1e-4);
    lab.run(1);
    lab.scope.press('stop');
    lab.run(0.1);
    const before = [...lab.traces[0]!.low];
    lab.change((s) => { s.tdiv = 1e-6; s.channels[0]!.pos = 2; });
    lab.run(0.1);
    lab.change((s) => { s.tdiv = 1e-4; s.channels[0]!.pos = 0; });
    lab.run(0.1);
    expect([...lab.traces[0]!.low]).toEqual(before);
  });
});
