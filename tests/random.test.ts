import { expect, test } from 'vitest';
import { join } from '../src/circuit/signal';
import { pulses, sine } from '../src/signals/wave';
import { Lab, plain } from './lab';
import { random } from './support';

// Runs of 100 settings each. A busy computer needs more than the usual 5 seconds.
test.each([5, 6, 7])('random settings never fail, seed %i', { timeout: 20000 }, (seed) => {
  const next = random(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
  const signal = join(plain(pulses({ period: 1e-6, width: 3e-7, low: 0, high: 1, rise: 5e-9 })), plain(sine(0.4, 60)));
  const lab = new Lab(signal);
  for (let i = 0; i < 100; i++) {
    lab.change((s) => {
      s.tdiv = 5e-9 * 10 ** (next() * 7);
      s.delay = pick([0, 0, (next() - 0.5) * 20 * s.tdiv, 1e-3]);
      Object.assign(s.channels[0]!, { scale: 2e-3 * 10 ** (next() * 3), pos: (next() - 0.5) * 16 });
      s.channels.forEach((channel, k) => { channel.on = k === 0 ? next() > 0.1 : next() > 0.6; });
      Object.assign(s.trigger, { source: pick([0, 0, 0, 1, 4, 5]), level: next() * 2 - 0.5, slope: pick(['Rising', 'Falling', 'Either']), mode: pick(['Auto', 'Normal']) });
    });
    if (next() > 0.7) lab.scope.press(pick(['run', 'run', 'stop', 'single', 'force', 'middle']));
    lab.run(0.07);
    for (const { from, step, low, high } of lab.traces) {
      expect(from).toBeGreaterThan(-0.01);
      expect(from + step * (low.length - 1)).toBeLessThan(1.01);
      expect(low.every(Number.isFinite) && (!high || high.every(Number.isFinite))).toBe(true);
    }
  }
});
