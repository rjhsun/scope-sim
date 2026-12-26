import { describe, expect, test } from 'vitest';
import { through } from '../src/circuit/signal';
import type { Signal } from '../src/circuit/signal';
import type { Measure, MeasureType } from '../src/scope/measure';
import { Scope } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { instant, later } from '../src/signals/time';
import { pulses, sine, steady, sum, triangle } from '../src/signals/wave';
import { plain, smooth } from './lab';

const none = plain(steady(0));
/** Readings after a while, for signals on CH1 and up. */
function read(signals: Signal[], types: (MeasureType | Measure)[], change: (settings: Settings) => void = () => {}) {
  const settings = defaults();
  signals.forEach((_, i) => { settings.channels[i]!.on = true; });
  settings.measures = types.map((type) => (typeof type === 'string' ? { type, source: 0, to: null } : type));
  change(settings);
  const start = instant(100);
  const scope = new Scope(settings, [0, 1, 2, 3, 4].map((i) => signals[i] ?? none), start);
  let frame = scope.frame(start);
  const time = Math.max(0.5, 30 * settings.tdiv);
  for (let i = 1; i <= 4; i++) frame = scope.frame(later(start, (i / 4) * time));
  return frame.readings;
}
const value = (signals: Signal[], type: MeasureType | Measure, change?: (settings: Settings) => void) => read(signals, [type], change)[0]!.value;
describe('readings', () => {
  test('voltages of a sine', () => {
    const signal = plain(sum(sine(2, 1000), steady(0.5)));
    // Exactly one cycle fits across the screen.
    const [pp, high, low, amplitude, mean, dc, ac] = read([signal], ['Peak to peak', 'Maximum', 'Minimum', 'Amplitude', 'Mean', 'DC RMS', 'AC RMS']);
    expect(pp!.value).toBeGreaterThan(3.98);
    expect(pp!.value).toBeLessThan(4.25);
    expect(high!.value).toBeCloseTo(2.55, 0);
    expect(low!.value).toBeCloseTo(-1.55, 0);
    expect(amplitude!.value).toBeCloseTo(pp!.value, 9);
    expect(mean!.value).toBeCloseTo(0.5, 2);
    expect(dc!.value).toBeCloseTo(Math.sqrt(2 + 0.25), 2);
    expect(ac!.value).toBeCloseTo(Math.SQRT2, 2);
  });

  test('levels and times of a pulse', () => {
    const signal = plain(pulses({ period: 2e-4, width: 5e-5, low: -1, high: 2, rise: 1e-6 }));
    const [top, base, period, freq, plus, minus, duty, rise] = read([signal], ['Top', 'Base', 'Period', 'Frequency', '+ Width', '− Width', 'Duty cycle', 'Rise time']).map((each) => each.value);
    expect(top).toBeCloseTo(2, 2);
    expect(base).toBeCloseTo(-1, 2);
    expect(period! / 2e-4).toBeCloseTo(1, 3);
    expect(freq).toBeCloseTo(1 / period!, 6);
    expect(plus! / 5e-5).toBeCloseTo(1, 2);
    expect(minus! / 1.5e-4).toBeCloseTo(1, 2);
    expect(duty).toBeCloseTo(25, 0);
    expect(rise! / 1e-6).toBeCloseTo(1, 1);
  });

  test('a triangle has no flat top', () => {
    expect(value([plain(triangle(2, 2e-4))], 'Amplitude')).toBeGreaterThan(3.95);
  });

  test('overshoot of a ringing step', () => {
    const [re, im] = [-2e5, 2e6];
    // A resonance with a gain of 1 at 0 Hz.
    const signal = through(pulses({ period: 1e-4, width: 5e-5, low: 0, high: 3, rise: 1e-8 }), { direct: 0, modes: [{ pole: { re, im }, residue: { re: 0, im: -(re * re + im * im) / (2 * im) } }] });
    const seen = value([signal], 'Overshoot', (s) => { s.tdiv = 1e-5; s.trigger.level = 1; s.channels[0]!.scale = 2; });
    expect(seen).toBeGreaterThan(100 * Math.exp((Math.PI * re) / im) - 4);
    expect(seen).toBeLessThan(100 * Math.exp((Math.PI * re) / im) + 6);
  });

  test.each([3.5e-9, 17.5e-9, 2e-7, 5e-5])('a rise of %d s', (rise) => {
    const signal = through(pulses({ period: 40 * rise, width: 20 * rise, low: 0, high: 3, rise: rise / 100 }), smooth(rise));
    const tdiv = [5e-9, 1e-8, 1e-7, 2e-5][[3.5e-9, 17.5e-9, 2e-7, 5e-5].indexOf(rise)]!;
    const [up, down] = read([signal], ['Rise time', 'Fall time'], (s) => { s.tdiv = tdiv; s.trigger.level = 1.5; s.channels[0]!.pos = -2; });
    expect(up!.value / rise).toBeGreaterThan(0.9);
    expect(up!.value / rise).toBeLessThan(1.12);
    expect(up!.limited).toBe(false);
    expect(Number.isNaN(down!.value)).toBe(true);
  });

  test('a rise time follows the edge across the screen, and goes once a part is cut off', () => {
    const signal = through(pulses({ period: 1e-5, width: 5e-6, low: 0, high: 3, rise: 1e-9 }), smooth(3e-8));
    for (let place = -4; place <= 4; place++) {
      const seen = value([signal], 'Rise time', (s) => { s.tdiv = 5e-8; s.delay = place * s.tdiv; s.trigger.level = 1.5; s.channels[0]!.pos = -2; });
      expect(Math.abs(seen / 3e-8 - 1)).toBeLessThan(0.12);
    }
    const cut = (place: number) => value([signal], 'Rise time', (s) => { s.tdiv = 5e-8; s.delay = place * s.tdiv; s.trigger.level = 1.5; s.channels[0]!.pos = -2; });
    expect(cut(5.5)).toBeNaN();
    // With only a sliver after the edge the screen shows too little of the top, but the time never turns negative.
    for (const place of [-4.9, -4.7, 4.9]) expect(cut(place) >= 0 || Number.isNaN(cut(place))).toBe(true);
  });

  test('sample spacing limits a rise time', () => {
    const signal = through(pulses({ period: 1e-3, width: 5e-4, low: 0, high: 3, rise: 1e-9 }), smooth(3.5e-9));
    const [reading] = read([signal], ['Rise time'], (s) => { s.trigger.level = 1.5; s.channels[0]!.pos = -2; });
    expect(reading!.limited).toBe(true);
    expect(reading!.value).toBeGreaterThan(3.5e-9);
  });

  test('delay and phase are positive when source 2 comes later', () => {
    const [a, b] = [plain(sine(2, 1000)), plain({ ...sine(1, 1000), sines: [{ ampl: 1, freq: 1000, phase: -Math.PI / 3 }] })];
    const slow = (s: Settings) => { s.tdiv = 2e-4; };
    expect(value([a, b], { type: 'Delay', source: 0, to: 1 }, slow) / (1e-3 / 6)).toBeCloseTo(1, 1);
    expect(Math.abs(value([a, b], { type: 'Phase', source: 0, to: 1 }, slow) - 60)).toBeLessThan(1);
    expect(Math.abs(value([a, b], { type: 'Phase', source: 1, to: 0 }, slow) + 60)).toBeLessThan(1);
    // Unrelated signals have no phase.
    expect(value([a, plain(sine(1, 1370))], { type: 'Phase', source: 0, to: 1 }, slow)).toBeNaN();
  });

  test('needs enough on the screen', () => {
    const signal = plain(sine(2, 1000));
    expect(value([signal], 'Frequency', (s) => { s.tdiv = 5e-5; })).toBeNaN();
    expect(value([plain(sine(0.02, 1000))], 'Frequency')).toBeNaN();
    expect(value([signal], { type: 'Mean', source: 2, to: null })).toBeNaN();
    expect(value([signal], { type: 'Delay', source: 0, to: 1 })).toBeNaN();
  });

  test('a trace off the screen gives a doubtful and wrong answer', () => {
    const [pp, freq] = read([plain(sine(5, 2000))], ['Peak to peak', 'Frequency']);
    expect(pp).toMatchObject({ clipped: true });
    expect(pp!.value).toBeCloseTo(8, 9);
    expect(freq!.clipped).toBe(false);
    expect(freq!.value).toBeCloseTo(2000, -1);
  });

  test('an aliased trace gives the alias', () => {
    const seen = value([plain(sine(2, 1000100))], 'Frequency', (s) => { s.tdiv = 1e-2; });
    expect(seen).toBeCloseTo(100, 0);
  });

  test('the probe ratio scales voltages and nothing else', () => {
    const [mean, freq] = read([plain(sum(sine(2, 2000), steady(1)))], ['Mean', 'Frequency'], (s) => { s.channels[0]!.ratio = 10; });
    expect(mean!.value).toBeCloseTo(10, 0);
    expect(freq!.value).toBeCloseTo(2000, -1);
  });
});
