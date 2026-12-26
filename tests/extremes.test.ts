import { expect, test } from 'vitest';
import { BOARDS } from '../src/bench/boards';
import type { BoardName } from '../src/bench/boards';
import { inputsFor } from '../src/bench/inputs';
import { sample } from '../src/circuit/signal';
import { extremes } from '../src/scope/trigger';
import { instant } from '../src/signals/time';
import { benchWith } from './lab';

const spans = { 'f-in': 1e-3, 'f-rc': 1e-3, 'f-buf': 1e-3, 'f-div': 1e-3, 'd-clk': 1e-6, 'd-pwm': 5e-5, 'd-data': 1e-3, 'p-rect': 1 / 60, 'p-sw': 1.1e-5, 'p-rail': 1.1e-5, 'm-a': 1e-3, 'm-c': 5e-6, 'm-d': 2e-3 };
// Push Level, Auto Scale and the ripple challenge depend on it.
test.each(Object.entries(spans))('the extremes of %s match a dense look', (tip, span) => {
  const [board] = Object.entries(BOARDS).find(([, points]) => points.some(({ id }) => id === tip))!;
  for (const front of [{ coupling: 'DC', limit: false, invert: false }, { coupling: 'AC', limit: true, invert: false }] as const) {
    const signal = inputsFor(benchWith(board as BoardName, { tip, clip: `${tip[0]}-g1` }), [front])[0]!;
    const seen = sample(signal, instant(3), span / 2e5, new Float64Array(2.2e5));
    const [low, high] = [seen.reduce((a, b) => Math.min(a, b)), seen.reduce((a, b) => Math.max(a, b))];
    const [bottom, top] = extremes(signal, instant(3));
    expect(Math.abs(bottom - low)).toBeLessThan(0.01 * (high - low));
    expect(Math.abs(top - high)).toBeLessThan(0.01 * (high - low));
  }
});
