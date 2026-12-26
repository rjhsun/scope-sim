import { describe, expect, test } from 'vitest';
import { inputsFor } from '../src/bench/inputs';
import { drawMystery } from '../src/bench/mystery';
import { Scope } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import { extremes, findEdge } from '../src/scope/trigger';
import { instant, later } from '../src/signals/time';
import { benchWith, settingsOf } from './lab';
import { random } from './support';

const draw = (seed: number) => drawMystery(random(seed));
const on = (tip: string, seed: number) => ({ ...benchWith('Mystery', { tip, clip: 'm-g1' }), mystery: draw(seed) });
const front = { coupling: 'DC', limit: false, invert: false } as const;
const see = (tip: string, seed: number) => inputsFor(on(tip, seed), [front])[0]!;

describe.each([1, 2, 3, 4, 5, 6])('mystery signals, draw %i', (seed) => {
  test.each(['m-a', 'm-b', 'm-c', 'm-d'])('Auto Scale shows %s', (tip) => {
    const bench = on(tip, seed);
    let now = instant(100);
    const scope = new Scope(defaults(), inputsFor(bench, defaults().channels), now);
    scope.press('scale');
    const scaled = settingsOf(scope.frame(now).scaled);
    scope.set(scaled, inputsFor(bench, scaled.channels));
    let state = '';
    for (let i = 0; i < 30; i++) state = scope.frame(now = later(now, 1 / 30)).state;
    expect(state).toBe('Triggered');
  });

  test('A shows its full strength to Auto Scale at any moment', () => {
    const { ampl, depth, tone } = draw(seed).radio;
    for (let i = 0; i < 5; i++) {
      const [low, high] = extremes(see('m-a', seed), instant(3, i / 5 / tone));
      expect(((high - low) * 10) / (2 * ampl * (1 + depth))).toBeCloseTo(1, 1);
    }
  });

  test('C keeps its rate while its width changes', () => {
    const { freq, sweep, high } = draw(seed).lamp;
    const signal = see('m-c', seed);
    const edge = { level: high / 20, hysteresis: high / 100 };
    const widths = Array.from({ length: 12 }, (_, i) => {
      const start = later(instant(7), (i / 12) * (sweep / freq));
      const up = later(start, findEdge(signal, start, 1, { slope: 'Rising', ...edge }, 1e5)!);
      const next = later(up, 1e-7);
      expect(findEdge(signal, next, 1, { slope: 'Rising', ...edge }, 1e5)! * freq).toBeCloseTo(1, 3);
      return findEdge(signal, next, 1, { slope: 'Falling', ...edge }, 1e5)! * freq;
    });
    expect(Math.min(...widths)).toBeLessThan(0.3);
    expect(Math.max(...widths)).toBeGreaterThan(0.7);
  });
});

test('every draw differs', () => {
  expect(new Set([1, 2, 3, 4].map((seed) => JSON.stringify(draw(seed)))).size).toBe(4);
});
