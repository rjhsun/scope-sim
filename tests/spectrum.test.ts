import { describe, expect, test } from 'vitest';
import { inputsFor } from '../src/bench/inputs';
import type { Signal } from '../src/circuit/signal';
import type { Trace } from '../src/scope/record';
import { Scope } from '../src/scope/scope';
import { defaults, sampleRate } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { levelsOf, spanOf, startSpan, turnSpan, widenSpan } from '../src/scope/spectrum';
import { instant, later } from '../src/signals/time';
import { sine, steady } from '../src/signals/wave';
import { at, benchWith, plain } from './lab';
import { random } from './support';

const start = instant(100);
function look(signal: Signal, change: (settings: Settings) => void) {
  const settings = defaults();
  settings.math.op = 'FFT';
  change(settings);
  const none = plain(steady(0));
  const scope = new Scope(settings, [signal, none, none, none, none], start);
  const time = Math.max(0.3, 25 * settings.tdiv);
  let frame = scope.frame(start);
  for (let i = 1; i <= 3; i++) frame = scope.frame(later(start, (i / 3) * time));
  const trace = frame.traces!.find(({ channel }) => channel === 4)!;
  const { low, span } = spanOf(settings.math, frame.rate);
  /** dBV at a frequency, or the strongest between two. */
  const level = (freq: number, to = freq) => {
    let best = -Infinity;
    for (let i = 0; i <= 20; i++) best = Math.max(best, at(trace, (freq + ((to - freq) * i) / 20 - low) / span));
    return settings.math.top + (best - 4) * settings.math.db;
  };
  return { trace, level, frame, settings };
}
/** Frequency of the highest point. */
const peak = ({ low, step }: Trace, view: { low: number; span: number }) => view.low + low.indexOf(Math.max(...low)) * step * view.span;

describe('FFT', () => {
  test('matches a plain Fourier sum', () => {
    const next = random(3);
    const values = Float64Array.from({ length: 4096 }, () => next() - 0.5);
    const levels = levelsOf(values, 'Rectangular');
    for (const k of [0, 1, 7, 1000, 2047, 2048]) {
      let [re, im] = [0, 0];
      values.forEach((value, i) => { re += value * Math.cos((2 * Math.PI * k * i) / 4096); im += value * Math.sin((2 * Math.PI * k * i) / 4096); });
      expect(levels[k]).toBeCloseTo((Math.hypot(re, im) / 4096) * (k === 0 || k === 2048 ? 1 : Math.SQRT2), 9);
    }
  });

  test('1 V RMS reads 0 dBV in every window', () => {
    // The peak falls between two lines here. A rectangular window then reads low, as on a real scope.
    for (const [window, error] of [['Hann', 0.2], ['Flat top', 0.1], ['Rectangular', 1]] as const) {
      const { level } = look(plain(sine(Math.SQRT2, 50e3)), (s) => { s.math.window = window; s.math.span = 1e5; s.math.center = 5e4; });
      expect(Math.abs(level(49e3, 51e3)), window).toBeLessThan(error);
    }
  });

  test('a flat top window keeps the level between two lines', () => {
    const worst = (window: 'Flat top' | 'Rectangular') => look(plain(sine(Math.SQRT2, 50500)), (s) => { s.math.window = window; s.math.span = 2e4; s.math.center = 5e4; });
    expect(Math.abs(worst('Flat top').level(5e4, 51e3))).toBeLessThan(0.2);
  });

  test('uses the volts that the screen shows', () => {
    const { level } = look(plain(sine(Math.SQRT2, 50e3)), (s) => { s.channels[0]!.ratio = 10; s.math.span = 1e5; s.math.center = 5e4; });
    expect(level(49e3, 51e3)).toBeCloseTo(20, 0);
  });

  test('a tone above half the sample rate folds back', () => {
    const { trace, frame, settings } = look(plain(sine(2, 9.3e6)), (s) => { s.tdiv = 1e-3; });
    expect(frame.rate).toBe(1e7);
    expect(peak(trace, spanOf(settings.math, frame.rate)) / 7e5).toBeCloseTo(1, 1);
  });

  test('finds the tone hidden on the Mystery board', () => {
    const bench = benchWith('Mystery', { tip: 'm-b', clip: 'm-g2' });
    const inputs = inputsFor(bench, defaults().channels);
    const { level } = look(inputs[0]!, (s) => { s.tdiv = 5e-4; Object.assign(s.channels[0]!, { ratio: 10, scale: 0.05 }); Object.assign(s.math, { span: 2e4, center: 23e3 }); });
    // 5 percent of the large tone is 26 dB down. The gap between them is far lower.
    expect(level(25.5e3, 26.5e3) - level(19.5e3, 20.5e3)).toBeCloseTo(-26, 0);
    expect(level(23e3)).toBeLessThan(level(26e3) - 15);
  });

  test('the span keeps its start at 0 Hz, and otherwise its center', () => {
    const { math } = defaults();
    turnSpan(math, 1e8, 1e-4, -1);
    expect(math).toMatchObject({ span: 2e7, center: 1e7 });
    math.center = 1.5e7;
    turnSpan(math, 1e8, 1e-4, -1);
    expect(math).toMatchObject({ span: 1e7, center: 1.5e7 });
    for (let i = 0; i < 40; i++) turnSpan(math, 1e8, 1e-4, -1);
    // 1 ms on the screen tells lines 1 kHz apart, so 50 kHz is enough.
    expect(math.span).toBe(5e4);
    for (let i = 0; i < 40; i++) turnSpan(math, 1e8, 1e-4, 1);
    expect(math.span).toBe(0);
  });

  test('needs only its own source', () => {
    const { frame, settings } = look(plain(sine(1, 1e4)), () => {});
    expect(frame.mathless).toBe(false);
    expect(sampleRate({ ...settings, tdiv: 1e-6 })).toBe(1e9);
  });

  test('starts near the signal and widens with a faster time scale', () => {
    const math = { ...defaults().math, op: 'FFT' as const, span: 0 };
    startSpan(math, 1e8, 1e-4);
    expect([math.span, math.center]).toEqual([5e4, 2.5e4]);
    widenSpan(math, 1e8, 1e-3);
    expect(math.span).toBe(5e4);
    widenSpan(math, 1e9, 1e-5);
    expect([math.span, math.center]).toEqual([5e5, 2.5e5]);
    // A chosen center stays.
    Object.assign(math, { span: 5e4, center: 1e6 });
    widenSpan(math, 1e9, 1e-5);
    expect([math.span, math.center]).toEqual([5e5, 1e6]);
    // Everything shows when no smaller span is useful.
    startSpan(math, 1e3, 1e-3);
    expect(math.span).toBe(0);
  });
});
