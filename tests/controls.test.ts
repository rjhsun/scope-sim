import { describe, expect, test } from 'vitest';
import type { Generator } from '../src/bench/generator';
import { inputsFor } from '../src/bench/inputs';
import { inverted, join, through, valueAt } from '../src/circuit/signal';
import { autoScale } from '../src/scope/autoscale';
import { CORNER, couple } from '../src/scope/coupling';
import { defaults } from '../src/scope/settings';
import { extremes } from '../src/scope/trigger';
import { instant, later } from '../src/signals/time';
import { levels, pulses, sine, steady, sum, triangle } from '../src/signals/wave';
import { Lab, at, plain, range, wired, settingsOf } from './lab';

const now = instant(50);
const generator: Generator = { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 };
const waves = {
  sine: sum(sine(1, 70e3), steady(0.5)),
  pulse: pulses({ period: 3e-5, width: 7e-6, low: -1, high: 2, rise: 1e-7 }),
  triangle: triangle(1, 20e3),
  'single event': levels([[0, 0], [2e-5, 3]], 1e-7, { before: 3, start: later(now, 1e-5) }),
};

describe('trigger coupling', () => {
  const rate = 2 * Math.PI * CORNER;
  const pole = { re: -rate, im: 0 };
  // The same filters, solved from the wave itself.
  const low = { direct: 0, modes: [{ pole, residue: { re: rate, im: 0 } }] };
  const high = { direct: 1, modes: [{ pole, residue: { re: -rate, im: 0 } }] };
  // An input that adds a decay and a ringing of its own.
  const front = { direct: 0, modes: [{ pole: { re: -2e6, im: 0 }, residue: { re: 1.5e6, im: 0 } }, { pole: { re: -5e5, im: 3e6 }, residue: { re: 1e5, im: 2e5 } }] };

  test.each(Object.entries(waves))('filters a %s', (_, wave) => {
    for (let i = 0; i < 200; i++) {
      const t = later(now, i * 3.7e-7);
      expect(valueAt(couple(plain(wave), 'HF reject'), t)).toBeCloseTo(valueAt(through(wave, low), t), 9);
      expect(valueAt(couple(plain(wave), 'LF reject'), t)).toBeCloseTo(valueAt(through(wave, high), t), 9);
    }
  });

  test.each(Object.entries(waves))('both parts of a %s add up', (_, wave) => {
    const signal = through(wave, front);
    for (let i = 0; i < 200; i++) {
      const t = later(now, i * 3.7e-7);
      const total = valueAt(couple(signal, 'HF reject'), t) + valueAt(couple(signal, 'LF reject'), t);
      expect(total).toBeCloseTo(valueAt(signal, t), 9);
      // A low pass output y follows its input x as y′ = rate · (x − y).
      const slow = couple(signal, 'HF reject');
      const slope = (valueAt(slow, later(t, 1e-10)) - valueAt(slow, later(t, -1e-10))) / 2e-10;
      expect(slope / rate).toBeCloseTo(valueAt(signal, t) - valueAt(slow, t), 2);
    }
  });

  test('HF reject steadies a slow sine under fast noise', () => {
    const noisy = join(plain(sine(2, 1000)), plain(sine(0.8, 1.37e6)));
    const spread = (coupling: 'DC' | 'HF reject') => {
      const lab = new Lab(noisy, (s) => { s.trigger.coupling = coupling; s.trigger.slope = 'Rising'; s.tdiv = 2e-4; s.memory = 1e4; });
      let falling = 0;
      for (let i = 0; i < 40; i++) {
        lab.run(0.04);
        // The slow sine rises after a good trigger. A quarter cycle later it is near its top.
        for (const trace of lab.traces) if (at(trace, 0.5 + 0.125) < 0.5) falling++;
      }
      return falling;
    };
    expect(spread('DC')).toBeGreaterThan(5);
    expect(spread('HF reject')).toBe(0);
  });

  test('LF reject triggers on a small fast signal that rides on a large slow one', () => {
    const lab = new Lab(join(plain(sine(3, 60)), plain(sine(0.5, 1e6))), (s) => { s.tdiv = 2e-7; s.trigger.mode = 'Normal'; s.channels[0]!.scale = 1; });
    lab.change((s) => { s.trigger.coupling = 'LF reject'; });
    expect(lab.run(1).state).toBe('Triggered');
    for (const trace of lab.traces) expect(at(trace, 0.5 + 0.125) - at(trace, 0.5 - 0.125)).toBeCloseTo(1, 0);
  });
});

describe('invert', () => {
  test.each(Object.entries(waves))('turns a %s over', (_, wave) => {
    const signal = plain(wave);
    for (let i = 0; i < 50; i++) expect(valueAt(inverted(signal), later(now, i * 1e-6))).toBeCloseTo(-valueAt(signal, later(now, i * 1e-6)), 12);
    const [low, high] = extremes(signal, now);
    const [flippedLow, flippedHigh] = extremes(inverted(signal), now);
    expect(flippedLow).toBeCloseTo(-high, 6);
    expect(flippedHigh).toBeCloseTo(-low, 6);
  });

  test('turns a stopped trace over at once', () => {
    for (const tdiv of [1e-4, 1e-7]) {
      const lab = new Lab(plain(sum(sine(1, 1000), steady(1))), (s) => { s.tdiv = tdiv; s.trigger.level = 1; s.channels[0]!.pos = 0.5; });
      lab.run(1);
      lab.scope.press('stop');
      lab.run(0.1);
      const before = at(lab.traces[0]!, 0.75);
      lab.change((s) => { s.channels[0]!.invert = true; });
      lab.run(0.1);
      expect(at(lab.traces[0]!, 0.75) - 0.5).toBeCloseTo(0.5 - before, 5);
      const { low, high } = lab.traces[0]!;
      if (high) expect(low.every((value, i) => value <= high[i]!)).toBe(true);
    }
  });

  test('inverted input triggers on the edge that the screen shows', () => {
    const [signal] = inputsFor(wired(generator), defaults().channels.map((channel) => ({ ...channel, invert: true })));
    const lab = new Lab(signal!, (s) => { Object.assign(s.channels[0]!, { invert: true, scale: 0.05 }); });
    expect(lab.run(1).state).toBe('Triggered');
    expect(at(lab.traces[0]!, 0.6)).toBeGreaterThan(1);
  });
});

test('a long holdoff still counts as triggered', () => {
  const lab = new Lab(plain(sine(2, 1000)), (s) => { s.trigger.holdoff = 1; });
  lab.run(2);
  for (let i = 0; i < 30; i++) expect(lab.run(0.1).state).toBe('Triggered');
});

describe('Auto Scale', () => {
  test.each([
    ['sine', 1000, 2, 0], ['sine', 25e6, 1, 0], ['square', 1e7, 5, 2.5], ['triangle', 60, 10, 0], ['pulse', 1e5, 3.3, 1.65], ['sine', 2, 4, 0],
  ] as const)('shows a %s at %d Hz, %d Vpp, offset %d V', (shape, freq, ampl, offset) => {
    const settings = defaults();
    settings.trigger.coupling = 'HF reject';
    const inputs = inputsFor(wired({ shape, freq, ampl, offset, duty: 0.2 }), settings.channels);
    const lab = new Lab(inputs[0]!, (s) => { s.delay = 1e-3; s.channels[0]!.scale = 5; s.channels[0]!.pos = 3; });
    lab.scope.press('stop');
    lab.scope.press('scale');
    const scaled = settingsOf(lab.run(0.03).scaled);
    lab.settings = scaled;
    // Two to five cycles fit across the screen.
    const cycles = 10 * scaled.tdiv * freq;
    expect(cycles).toBeGreaterThan(freq > 2 ? 1.99 : 1.5);
    expect(cycles).toBeLessThan(5.01);
    expect(lab.run(Math.max(1, 30 * scaled.tdiv)).state).toBe('Triggered');
    expect(lab.frame.mode).toBe('run');
    for (const { low, high } of lab.traces) {
      expect(Math.min(...low)).toBeGreaterThan(-4);
      expect(Math.max(...(high ?? low))).toBeLessThan(4);
    }
    expect(Math.abs(scaled.channels[0]!.pos)).toBeLessThanOrEqual(4);
    if (Math.abs(offset) < ampl) expect(range(lab.traces[0]!)).toBeGreaterThan(1.9);
  });

  test('needs AC coupling to show ripple on a high voltage', () => {
    const scale = (coupling: 'DC' | 'AC') => {
      const settings = defaults();
      settings.channels[0]!.coupling = coupling;
      const lab = new Lab(inputsFor(wired({ shape: 'square', freq: 333, ampl: 0.4, offset: 5, duty: 0.2 }), settings.channels)[0]!);
      lab.scope.press('scale');
      lab.settings = settingsOf(lab.run(0.03).scaled);
      lab.run(1);
      return { state: lab.frame.state, height: range(lab.traces[0]!) };
    };
    // Keeping 0 V on the screen leaves the ripple too small for the trigger, as on a real scope.
    expect(scale('DC').state).toBe('Auto');
    expect(scale('DC').height).toBeLessThan(0.6);
    expect(scale('AC').state).toBe('Triggered');
    expect(scale('AC').height).toBeGreaterThan(2);
  });

  test('shows every channel with a signal, keeps the coupling and skips open probes', () => {
    const settings = defaults();
    Object.assign(settings.channels[0]!, { coupling: 'AC', limit: true, ratio: 10 });
    const scaled = settingsOf(autoScale(settings, inputsFor(wired(generator), settings.channels), now));
    expect(scaled.channels.map(({ on }) => on)).toEqual([true, true, false, false]);
    expect(scaled.channels[0]).toMatchObject({ coupling: 'AC', limit: true, ratio: 10 });
    expect(scaled.channels[0]!.pos).toBeGreaterThan(1);
    expect(scaled.channels[1]!.pos).toBeLessThan(-1);
    expect(scaled.trigger).toMatchObject({ source: 0, slope: 'Rising', mode: 'Auto', coupling: 'DC' });
  });

  test('reports when there is no signal, and changes nothing', () => {
    const lab = new Lab(plain(steady(5)));
    lab.run(1);
    lab.scope.press('stop');
    lab.scope.press('scale');
    expect(lab.run(0.03)).toMatchObject({ scaled: expect.any(Array), mode: 'stop' });
    expect(lab.run(0.03).scaled).toBeUndefined();
  });
});

test('restore brings back a stopped trace after a reset', () => {
  const lab = new Lab(plain(sine(2, 1000)), (s) => { s.trigger.level = 1; });
  lab.run(1);
  lab.scope.press('stop');
  lab.run(0.1);
  const before = lab.traces.map(({ low }) => [...low]);
  const saved = structuredClone(lab.settings);
  lab.change((s) => Object.assign(s, defaults(), { tdiv: 1e-3 }));
  lab.scope.press('reset');
  expect(lab.run(0.5).mode).toBe('run');
  lab.change((s) => Object.assign(s, saved));
  lab.scope.press('restore');
  expect(lab.run(0.5).mode).toBe('stop');
  expect(lab.traces.map(({ low }) => [...low])).toEqual(before);
});
