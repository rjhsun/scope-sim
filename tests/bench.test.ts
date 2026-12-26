import { describe, expect, test } from 'vitest';
import { groundOf, startBench } from '../src/bench/bench';
import type { Bench, BenchProbe } from '../src/bench/bench';
import { BOARDS, TERMINALS, padOf, pointAt } from '../src/bench/boards';
import type { BoardName } from '../src/bench/boards';
import { BOUNCES, GLITCH } from '../src/bench/circuits';
import { inputsFor } from '../src/bench/inputs';
import { sample, valueAt } from '../src/circuit/signal';
import type { Signal } from '../src/circuit/signal';
import { Scope } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { extremes } from '../src/scope/trigger';
import { instant, later } from '../src/signals/time';
import { at } from './lab';

const fronts = defaults().channels;
const start = instant(20);
/** A bench with one board and probes in given places. Trimmers are right unless a test turns them. */
function benchWith(board: BoardName, ...probes: Partial<BenchProbe>[]): Bench {
  const bench = { ...startBench(), board };
  bench.probes = bench.probes.map((probe, i) => ({ ...probe, trim: 0, tip: null, clip: null, ...probes[i] }));
  return bench;
}
const see = (bench: Bench, index = 0): Signal => inputsFor(bench, fronts)[index]!;
const read = (signal: Signal, step: number, count: number, from = start) => sample(signal, from, step, new Float64Array(count));
/** Peak to peak at the tip, as a matching probe ratio shows it. */
const height = (bench: Bench, index = 0) => {
  const [low, high] = extremes(see(bench, index), start);
  return (high - low) * (bench.probes[index]!.ten ? 10 : 1);
};
const mean = (values: Float64Array) => values.reduce((total, v) => total + v, 0) / values.length;

describe('points', () => {
  test('every id is unique, and every test point has a pad for a spring', () => {
    const all = [...Object.values(BOARDS).flat(), ...TERMINALS];
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    for (const { id, node, pad } of Object.values(BOARDS).flat()) if (node !== 'gnd' && !pad) expect(pointAt(padOf(id)!).node).toBe('gnd');
    expect(padOf('gen-out')).toBeNull();
  });
});

describe('ground', () => {
  test('follows the clips on the same board', () => {
    expect(groundOf(benchWith('Digital', { tip: 'd-clk', clip: 'd-g1' }), 0)).toBe('lead');
    expect(groundOf(benchWith('Digital', { tip: 'd-clk', spring: true }), 0)).toBe('spring');
    expect(groundOf(benchWith('Digital', { tip: 'd-clk' }), 0)).toBe('floating');
    expect(groundOf(benchWith('Digital', { tip: 'd-clk' }, { clip: 'd-g3' }), 0)).toBe('shared');
    expect(groundOf(benchWith('Digital', { tip: 'd-clk' }, { tip: 'd-pwm', spring: true }), 0)).toBe('shared');
    // A clip on the generator does nothing for a board that has its own supply.
    expect(groundOf(benchWith('Digital', { tip: 'd-clk', clip: 'gen-gnd' }), 0)).toBe('floating');
    // The generator cable grounds the filter board.
    expect(groundOf(benchWith('Filter', { tip: 'f-rc' }), 0)).toBe('shared');
    expect(groundOf(benchWith('Filter', { tip: 'f-rc', clip: 'gen-gnd' }), 0)).toBe('lead');
    expect(groundOf(benchWith('Power', { tip: 'comp', clip: 'comp-gnd' }), 0)).toBe('lead');
    // A spring that touches no pad leaves the tip without its own ground.
    expect(groundOf(benchWith('Power', { tip: 'comp', spring: true }), 0)).toBe('shared');
  });
});

describe('boards', () => {
  test('filter gain follows the parts', () => {
    const ratio = (tip: string, freq: number) => {
      const bench = benchWith('Filter', { tip: 'f-in', clip: 'f-g1' }, { tip, clip: 'f-g2' });
      bench.generator.freq = freq;
      return height(bench, 1) / height(bench);
    };
    const cutoff = 1 / (2 * Math.PI * 1600 * 10e-9);
    expect(ratio('f-rc', cutoff)).toBeCloseTo(Math.SQRT1_2, 1);
    expect(ratio('f-rc', 10)).toBeCloseTo(1, 2);
    expect(ratio('f-buf', 10)).toBeCloseTo(2, 1);
    expect(ratio('f-buf', cutoff * 10)).toBeCloseTo(0.2, 1);
  });

  test('the converter makes 5 V with a small ripple, and its switch rings', () => {
    const rail = see(benchWith('Power', { tip: 'p-rail', spring: true, ten: false }));
    expect(mean(read(rail, 1e-8, 10000))).toBeCloseTo(5, 1);
    expect(height(benchWith('Power', { tip: 'p-rail', spring: true, ten: false }))).toBeGreaterThan(0.025);
    expect(height(benchWith('Power', { tip: 'p-rail', spring: true, ten: false }))).toBeLessThan(0.08);
    const [low, high] = extremes(see(benchWith('Power', { tip: 'p-sw', spring: true })), start);
    expect(high * 10).toBeGreaterThan(14);
    expect(high * 10).toBeLessThan(19);
    expect(low * 10).toBeLessThan(-2);
  });

  test('the rectifier follows the mains', () => {
    const signal = see(benchWith('Power', { tip: 'p-rect', clip: 'p-g1' }));
    const [low, high] = extremes(signal, start);
    expect(high * 10).toBeCloseTo(12.6, 1);
    expect((high - low) * 10).toBeGreaterThan(0.8);
    expect((high - low) * 10).toBeLessThan(1.8);
    // It peaks a quarter of a mains cycle after the line crosses zero.
    expect(valueAt(signal, instant(20, 1 / 240)) * 10).toBeCloseTo(12.6, 1);
  });

  test('the ready line glitches once in many cycles', () => {
    const signal = see(benchWith('Digital', { tip: 'd-flag', spring: true }));
    const values = read(signal, 4e-9, Math.round((GLITCH.every * 1e-6) / 4e-9));
    let rises = 0;
    for (let i = 1; i < values.length; i++) if (values[i - 1]! < 0.165 && values[i]! >= 0.165) rises++;
    expect(rises).toBe(GLITCH.every + 1);
  });

  test('every circuit solves with every probe, ground and load', () => {
    let count = 0;
    for (const [board, points] of Object.entries(BOARDS) as [BoardName, (typeof BOARDS)[BoardName]][]) {
      for (const { id: tip } of [...points.filter(({ pad }) => !pad), ...TERMINALS]) {
        for (const probe of [{ ten: true, trim: 0.22 }, { ten: true, trim: -0.4 }, { ten: true, trim: 0.4 }, { ten: false }]) {
          for (const ground of [{ clip: points.find(({ node }) => node === 'gnd')!.id }, { spring: true }, {}]) {
            const bench = benchWith(board, { tip, ...probe, ...ground }, { tip, ten: false }, { tip: points[2]!.id, trim: -0.18 });
            const front = { coupling: count % 2 ? 'AC' : 'DC', limit: count % 3 === 0, invert: false } as const;
            const signal = inputsFor(bench, [front, front, front, front])[0]!;
            expect(Number.isFinite(valueAt(signal, start))).toBe(true);
            count++;
          }
        }
      }
    }
    expect(count).toBeGreaterThan(500);
  }, 30000);
});

describe('what goes wrong', () => {
  test('a 1x menu ratio makes a 10x probe read 10 times too small', () => {
    const bench = benchWith('Filter', { tip: 'f-in', clip: 'f-g1' });
    const [low, high] = extremes(see(bench), start);
    expect(high - low).toBeCloseTo(0.2, 2);
  });

  test('a wrong trimmer bends the corners of the 1 kHz terminal', () => {
    const corner = (trim: number) => {
      const signal = see(benchWith('Filter', { tip: 'comp', clip: 'comp-gnd', trim }));
      return (valueAt(signal, later(start, 5e-6)) - valueAt(signal, later(start, 4.9e-4))) * 10;
    };
    expect(corner(0.22)).toBeGreaterThan(0.3);
    expect(corner(-0.18)).toBeLessThan(-0.3);
    expect(Math.abs(corner(0))).toBeLessThan(0.02);
  });

  test('1x rounds off a fast clock', () => {
    const fast = height(benchWith('Digital', { tip: 'd-clk', spring: true }));
    expect(fast).toBeGreaterThan(3.2);
    const slow = read(see(benchWith('Digital', { tip: 'd-clk', spring: true, ten: false })), 1e-10, 1000);
    // It never settles, and takes far longer to rise.
    const riseOf = (values: Float64Array) => {
      const [low, high] = [Math.min(...values), Math.max(...values)];
      return values.filter((v) => v > low + 0.1 * (high - low) && v < low + 0.9 * (high - low)).length;
    };
    expect(riseOf(slow)).toBeGreaterThan(5 * riseOf(read(see(benchWith('Digital', { tip: 'd-clk', spring: true })), 1e-10, 1000)));
  });

  test('a probe pulls the 1 MΩ divider down, more so at 1x', () => {
    const level = (ten: boolean) => {
      const bench = benchWith('Filter', { tip: 'f-div', clip: 'f-g3', ten });
      Object.assign(bench.generator, { ampl: 0.02, offset: 2 });
      return see(bench).offset * (ten ? 10 : 1);
    };
    expect(level(true)).toBeCloseTo(2 / 1.05, 1);
    expect(level(false)).toBeCloseTo(4 / 3, 1);
  });

  test('a second probe changes what the first one reads', () => {
    const alone = benchWith('Filter', { tip: 'f-div', clip: 'f-g3' });
    const both = benchWith('Filter', { tip: 'f-div', clip: 'f-g3' }, { tip: 'f-div', ten: false });
    for (const { generator } of [alone, both]) Object.assign(generator, { offset: 2 });
    expect(see(both).offset).toBeLessThan(0.8 * see(alone).offset);
  });

  test('an open tip shows a little hum', () => {
    expect(height(benchWith('Digital'))).toBeGreaterThan(0.02);
    expect(height(benchWith('Digital'))).toBeLessThan(0.2);
  });

  test('hum rides on the signal of a board without a ground', () => {
    const floating = height(benchWith('Digital', { tip: 'd-pwm' }));
    const shared = height(benchWith('Digital', { tip: 'd-pwm' }, { clip: 'd-g2' }));
    expect(floating - shared).toBeGreaterThan(0.6);
    // Even a tip on the ground of the board sees it.
    expect(height(benchWith('Digital', { tip: 'd-g1' }))).toBeGreaterThan(0.6);
    expect(height(benchWith('Digital', { tip: 'd-g1', clip: 'd-g2' }))).toBeLessThan(1e-6);
  });

  test('a long lead rings, a spring does not, and a borrowed ground is worse', () => {
    const over = (probe: Partial<BenchProbe>, other: Partial<BenchProbe> = {}) => (height(benchWith('Digital', { tip: 'd-clk', ...probe }, other)) - 3.3) / 3.3;
    expect(over({ clip: 'd-g1' })).toBeGreaterThan(0.2);
    expect(over({ spring: true })).toBeLessThan(0.06);
    expect(over({}, { clip: 'd-g1' })).toBeGreaterThan(over({ clip: 'd-g1' }));
  });

  test('a shorted board goes dead until it is reset', () => {
    const bench = benchWith('Digital', { tip: 'd-pwm', clip: 'd-g1' }, { tip: 'comp', clip: 'd-clk' });
    bench.shorted = 'd-clk';
    expect(height(bench)).toBeLessThan(1e-6);
    // The terminal on the scope has its own supply.
    expect(height(bench, 1)).toBeGreaterThan(2.4);
    bench.shorted = null;
    expect(height(bench)).toBeGreaterThan(3.2);
    const filter = benchWith('Filter', { tip: 'gen-out' }, { tip: 'gen-sync' });
    filter.shorted = 'f-in';
    expect(height(filter)).toBeLessThan(1e-6);
    expect(height(filter, 1)).toBeGreaterThan(3);
  });
});

describe('with the scope', () => {
  const run = (bench: Bench, change: (settings: Settings) => void) => {
    const settings = defaults();
    for (const channel of settings.channels) channel.ratio = 10;
    change(settings);
    let time = start;
    const scope = new Scope(settings, inputsFor(bench, settings.channels), time);
    const tick = (seconds: number) => {
      let frame = scope.frame(time);
      for (let i = 0; i < Math.ceil(seconds * 30); i++) { time = later(time, 1 / 30); frame = scope.frame(time); if (frame.traces?.length) last = frame.traces; }
      return frame;
    };
    let last: NonNullable<ReturnType<Scope['frame']>['traces']> = [];
    return { scope, settings, tick, now: () => time, traces: () => last };
  };

  test('Single catches the button, with the time before it', () => {
    const bench = benchWith('Digital', { tip: 'd-btn', clip: 'd-g5' });
    const { scope, settings, tick, now, traces } = run(bench, (s) => { s.tdiv = 2e-4; s.channels[0]!.scale = 0.1; Object.assign(s.trigger, { level: 0.165, slope: 'Falling', mode: 'Normal' }); });
    scope.press('single');
    expect(tick(1).state).toBe('Wait');
    // The press arrives together with new inputs, between two frames.
    scope.set(settings, inputsFor(bench, settings.channels, later(now(), 0.01)));
    expect(tick(0.2).state).toBe('Stop');
    const [trace] = traces();
    expect(at(trace!, 0.4)).toBeCloseTo(3.3, 0);
    const middle = (i: number) => 0.5 + (BOUNCES[i]! + BOUNCES[i + 1]!) / 2 / 2e-3;
    [0, 1, 2, 3].forEach((i) => expect(at(trace!, middle(i))).toBeCloseTo(i % 2 ? 3.3 : 0, 0));
  });

  test('each press can be caught again', () => {
    const bench = benchWith('Digital', { tip: 'd-btn', clip: 'd-g5' });
    const { scope, settings, tick, now } = run(bench, (s) => { s.tdiv = 2e-4; s.channels[0]!.scale = 0.1; Object.assign(s.trigger, { level: 0.165, slope: 'Falling', mode: 'Normal' }); });
    for (let i = 0; i < 3; i++) {
      scope.press('single');
      expect(tick(0.5).state).toBe('Wait');
      scope.set(settings, inputsFor(bench, settings.channels, now()));
      expect(tick(0.5).state).toBe('Stop');
    }
  });

  test.each([['Digital', 'd-clk', 'd-g1', 1e7], ['Digital', 'd-data', 'd-g3', 0], ['Digital', 'd-flag', 'd-g4', 1e6], ['Power', 'p-sw', 'p-g2', 1e5], ['Mystery', 'm-a', 'm-g5', 3200], ['Mystery', 'm-b', 'm-g1', 2e4], ['Mystery', 'm-c', 'm-g2', 2.5e5], ['Mystery', 'm-d', 'm-g3', 0]] as const)('Auto Scale finds %s %s', (board, tip, clip, freq) => {
    const { scope, tick } = run(benchWith(board, { tip, clip }), () => {});
    scope.press('scale');
    const { scaled } = tick(0);
    expect(scaled).toBeTruthy();
    if (freq) {
      expect(10 * scaled!.tdiv * freq).toBeGreaterThan(1.5);
      expect(10 * scaled!.tdiv * freq).toBeLessThan(5.2);
    }
    scope.set(scaled!, inputsFor(benchWith(board, { tip, clip }), scaled!.channels));
    expect(tick(1).state).toBe('Trig’d');
  });

  test('ripple shows at 1x with AC coupling', () => {
    const bench = benchWith('Power', { tip: 'p-rail', spring: true, ten: false });
    const { scope, tick } = run(bench, (s) => { s.channels[0]!.coupling = 'AC'; });
    scope.press('scale');
    const { scaled } = tick(0);
    expect(scaled!.channels[0]!.scale).toBeLessThanOrEqual(0.02);
    scope.set(scaled!, inputsFor(bench, scaled!.channels));
    expect(tick(1).state).toBe('Trig’d');
  });

  // With DC coupling 0 V stays on the screen, so the ripple is smaller than the hysteresis.
  test.each([['DC', 'Auto'], ['AC', 'Trig’d']] as const)('Auto Scale on the rectifier with %s coupling ends in %s', (coupling, state) => {
    const bench = benchWith('Power', { tip: 'p-rect', clip: 'p-g1' });
    const { scope, tick } = run(bench, (s) => { s.channels[0]!.coupling = coupling; });
    scope.press('scale');
    const { scaled } = tick(0);
    expect(10 * scaled!.tdiv * 120).toBeGreaterThan(1.5);
    expect(10 * scaled!.tdiv * 120).toBeLessThan(5.2);
    scope.set(scaled!, inputsFor(bench, scaled!.channels));
    expect(tick(1).state).toBe(state);
  });
});
