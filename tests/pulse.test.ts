import { describe, expect, test } from 'vitest';
import { inputsFor } from '../src/bench/inputs';
import type { Signal } from '../src/circuit/signal';
import type { Trace } from '../src/scope/record';
import { Scope } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { instant, later } from '../src/signals/time';
import { pulses, steady } from '../src/signals/wave';
import { at, benchWith, plain } from './lab';

const start = instant(100);

describe('pulse width trigger', () => {
  const run = (signal: Signal, change: (settings: Settings) => void) => {
    const settings = defaults();
    Object.assign(settings.trigger, { type: 'Pulse width', mode: 'Normal', level: 1.5 });
    settings.tdiv = 1e-7;
    change(settings);
    const none = plain(steady(0));
    const scope = new Scope(settings, [signal, none, none, none, none], start);
    const traces: Trace[] = [];
    let frame = scope.frame(start);
    for (let i = 1; i <= 20; i++) { frame = scope.frame(later(start, i * 0.03)); traces.push(...frame.traces ?? []); }
    return { frame, traces };
  };
  const wave = plain(pulses({ period: 1e-5, width: 3e-7, low: 0, high: 3, rise: 1e-9 }));

  test.each([
    ['Positive', 'Shorter', 4e-7, true], ['Positive', 'Shorter', 2e-7, false], ['Positive', 'Longer', 2e-7, true], ['Positive', 'Longer', 4e-7, false],
    ['Negative', 'Longer', 9e-6, true], ['Negative', 'Shorter', 9e-6, false],
  ] as const)('%s pulses %s than %d s', (polarity, when, width, found) => {
    const { frame, traces } = run(wave, (s) => { Object.assign(s.trigger, { polarity, when, width }); });
    expect(frame.state).toBe(found ? 'Triggered' : 'Wait');
    // The end of the pulse sits at the trigger point.
    for (const trace of traces) expect(at(trace, 0.45) > 1.5).toBe(polarity === 'Positive');
  });

  test('measures a pulse that began in an earlier frame', () => {
    // The screen updates every 30 ms, and the pulse lasts 80 ms.
    const slow = plain(pulses({ period: 0.2, width: 0.08, low: 0, high: 3, rise: 1e-6 }));
    expect(run(slow, (s) => { Object.assign(s.trigger, { when: 'Longer', width: 0.07 }); }).traces.length).toBeGreaterThan(0);
    expect(run(slow, (s) => { Object.assign(s.trigger, { when: 'Longer', width: 0.09 }); }).traces).toHaveLength(0);
  });

  test('catches the rare glitch every time', () => {
    const inputs = inputsFor(benchWith('Digital', { tip: 'd-flag', clip: 'd-g4' }), defaults().channels);
    const { frame, traces } = run(inputs[0]!, (s) => { s.channels[0]!.scale = 0.1; Object.assign(s.trigger, { level: 0.165, width: 1e-7 }); });
    expect(frame.state).toBe('Triggered');
    expect(traces.length).toBeGreaterThan(10);
    // 40 ns before the end the line was still low.
    for (const trace of traces) {
      expect(at(trace, 0.48)).toBeGreaterThan(2.5);
      expect(at(trace, 0.44)).toBeLessThan(1);
      expect(at(trace, 0.6)).toBeLessThan(1);
    }
  });
});
