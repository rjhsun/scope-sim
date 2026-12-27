import { describe, expect, test } from 'vitest';
import { magnitude, tau } from '../src/circuit/complex';
import { Network, gainAt } from '../src/circuit/network';
import { OUTPUT_RESISTANCE, output } from '../src/bench/generator';
import { HUM, PARTS, connect, fastRatio, load, trimmer } from '../src/circuit/probe';
import type { FrontEnd, Ground, Probe } from '../src/circuit/probe';
import { drive, sample } from '../src/circuit/signal';
import type { Signal } from '../src/circuit/signal';
import { instant } from '../src/signals/time';
import { levels, pulses, steady } from '../src/signals/wave';
import type { Wave } from '../src/signals/wave';
import { integrate } from './support';

const flat: Probe = { ten: true, trim: 0 };
const straight: Probe = { ten: false, trim: 0 };
const dc: FrontEnd = { coupling: 'DC', limit: false };

interface Setup { probe?: Probe; ground?: Ground; front?: FrontEnd; ohms?: number }
/** A source with some resistance, and a probe on it. */
function bench({ probe = flat, ground = 'wired', front = dc, ohms = 50 }: Setup = {}) {
  const net = new Network().source('in', 'source').resistor('source', 'point', ohms);
  const out = connect(net, 'p', probe, ground, front, 'point');
  return { net, out, responses: net.respond(out) };
}
const see = (setup: Setup, wave: Wave): Signal => {
  const { responses } = bench(setup);
  return drive(responses, { in: wave, ...(setup.ground === 'floating' ? { 'p.float': HUM.float } : {}) });
};
const gain = (setup: Setup, freq: number) => magnitude(gainAt(bench(setup).responses.get('in')!, freq));
const step = (rise: number, height = 1) => levels([[0, height]], rise);
const sweep = (signal: Signal, start: number, dt: number, count: number) => sample(signal, instant(start), dt, new Float64Array(count));

/** 10 to 90 percent rise time of a step that starts and ends on the sweep. */
function riseOf(values: Float64Array, dt: number): number {
  const end = values.at(-1)!;
  const cross = (level: number) => {
    const k = values.findIndex((v) => v >= level * end);
    return (k - (values[k]! - level * end) / (values[k]! - values[k - 1]!)) * dt;
  };
  return cross(0.9) - cross(0.1);
}

describe('bandwidth', () => {
  test('a fast step reads near 3.5 ns, and near 17.5 ns with the limit', () => {
    const near = { ohms: 1 };
    const fast = sweep(see(near, step(1e-11)), -5e-9, 2e-11, 10000);
    expect(riseOf(fast, 2e-11)).toBeGreaterThan(3.3e-9);
    expect(riseOf(fast, 2e-11)).toBeLessThan(3.8e-9);
    const slow = sweep(see({ ...near, front: { ...dc, limit: true } }, step(1e-11)), -5e-9, 5e-11, 10000);
    expect(riseOf(slow, 5e-11)).toBeGreaterThan(17e-9);
    expect(riseOf(slow, 5e-11)).toBeLessThan(18.2e-9);
  });

  test('100 MHz reads about 71 percent', () => {
    expect(gain({ ohms: 1 }, 100e6) / gain({ ohms: 1 }, 1e6)).toBeGreaterThan(0.68);
    expect(gain({ ohms: 1 }, 100e6) / gain({ ohms: 1 }, 1e6)).toBeLessThan(0.78);
  });

  test('the screw has a real capacitor at both ends, and both dividers meet at 10', () => {
    // The screw turns from −0.4 to 0.4.
    for (const trim of [-0.4, 0, 0.4]) expect(trimmer(trim)).toBeGreaterThan(5e-12);
    const below = (trim: number) => PARTS.cableCapacitance + PARTS.inputCapacitance + trimmer(trim);
    for (const trim of [-0.3, 0, 0.3]) expect((below(trim) + PARTS.tipCapacitance) / PARTS.tipCapacitance).toBeCloseTo(fastRatio(trim), 9);
    expect(fastRatio(0)).toBe(10);
    expect(PARTS.tipResistance * PARTS.tipCapacitance).toBeCloseTo(PARTS.inputResistance * below(0), 12);
  });
  test('a 1x probe reaches about 6 MHz', () => {
    const middle = gain({ probe: straight, ohms: 1 }, 1e4);
    let freq = 1e6;
    while (gain({ probe: straight, ohms: 1 }, freq) > middle * Math.SQRT1_2) freq *= 1.01;
    expect(freq).toBeGreaterThan(5.5e6);
    expect(freq).toBeLessThan(6.5e6);
  });
});

describe('compensation', () => {
  test('a trimmed 10x probe divides by 10 at every frequency', () => {
    for (const freq of [0.1, 10, 1e3, 1e5, 5e6]) expect(gain({}, freq)).toBeCloseTo(0.1, 3);
  });

  test('trim sets the gain at high frequency and leaves DC alone', () => {
    for (const trim of [-0.25, -0.1, 0.1, 0.25]) {
      const setup = { probe: { ten: true, trim } };
      expect(gain(setup, 0.1)).toBeCloseTo(0.1, 4);
      expect(gain(setup, 1e6)).toBeCloseTo(0.1 * (1 + trim), 3);
      // A step starts at the high frequency gain and settles to the true level.
      const square = pulses({ period: 1e-3, width: 5e-4, low: 0, high: 2.5, rise: 5e-7 });
      const out = sweep(see({ probe: { ten: true, trim }, ohms: 1000 }, square), 0, 1e-6, 500);
      expect(Math.sign(out[3]! - out[490]!)).toBe(Math.sign(trim));
    }
  });
});

describe('loading', () => {
  const divider = (probe: Probe) => {
    const net = new Network().source('in', 'top').resistor('top', 'middle', 1e6).resistor('middle', 'gnd', 1e6);
    return magnitude(gainAt(net.respond(connect(net, 'p', probe, 'wired', dc, 'middle')).get('in')!, 0));
  };

  test('a 1 MΩ divider reads low by the amount the probe draws', () => {
    // 1 MΩ below, in parallel with the probe. A 10x probe is 10 MΩ and a 1x probe 1 MΩ.
    const lower = (probe: number) => 1 / (1e-6 + 1 / probe);
    expect(divider(flat) * 10).toBeCloseTo(lower(1e7) / (1e6 + lower(1e7)), 4);
    expect(divider(straight)).toBeCloseTo(lower(1e6 + PARTS.cableResistance) / (1e6 + lower(1e6 + PARTS.cableResistance)), 3);
  });

  test('a second probe loads the same point', () => {
    const reading = (second?: Probe) => {
      const net = new Network().source('in', 'top').resistor('top', 'middle', 1e6).resistor('middle', 'gnd', 1e6);
      if (second) load(net, 'q', second, 'middle');
      return magnitude(gainAt(net.respond(connect(net, 'p', flat, 'wired', dc, 'middle')).get('in')!, 0)) * 10;
    };
    expect(reading()).toBeGreaterThan(reading(flat));
    expect(reading(flat)).toBeCloseTo(1 / (1 + 1e6 * (1e-6 + 2e-7)), 4);
    expect(reading(straight)).toBeLessThan(reading(flat));
  });
});

describe('coupling', () => {
  test('AC removes the offset and passes the ripple', () => {
    const ac: FrontEnd = { coupling: 'AC', limit: false };
    const out = sweep(see({ probe: straight, front: ac }, { ...steady(5), sines: [{ ampl: 0.02, freq: 1e5, phase: 0 }] }), 0, 1e-7, 1000);
    expect(Math.max(...out)).toBeCloseTo(0.02, 4);
    expect(Math.min(...out)).toBeCloseTo(-0.02, 4);
  });

  test('the corner is near 10 Hz at 1x and 1 Hz at 10x', () => {
    const ac: FrontEnd = { coupling: 'AC', limit: false };
    const corner = 1 / (tau * PARTS.inputResistance * PARTS.couplingCapacitance);
    expect(corner).toBeGreaterThan(9);
    expect(corner).toBeLessThan(11);
    expect(gain({ probe: straight, front: ac }, corner)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(gain({ front: ac }, corner)).toBeGreaterThan(0.09);
  });
});

describe('ground', () => {
  test('a grounded probe shows a fast edge without ringing', () => {
    const clock = pulses({ period: 1e-7, width: 5e-8, low: 0, high: 3.3, rise: 2e-9 });
    const out = sweep(see({}, clock), 0, 1e-10, 1000).map((v) => v * 10);
    expect(Math.max(...out)).toBeCloseTo(3.3, 1);
    expect(Math.min(...out)).toBeCloseTo(0, 1);
    for (const { pole } of bench().responses.get('in')!.modes) expect(pole.im).toBe(0);
  });

  test('a floating board rides on hum and still shows its signal', () => {
    const wave = pulses({ period: 1e-3, width: 5e-4, low: 0, high: 3, rise: 1e-7 });
    const out = sweep(see({ ground: 'floating' }, wave), 0, 2e-5, 5000).map((v) => v * 10);
    const quiet = sweep(see({}, wave), 0, 2e-5, 5000).map((v) => v * 10);
    expect(Math.max(...quiet) - Math.min(...quiet)).toBeCloseTo(3, 1);
    expect(Math.max(...out) - Math.min(...out)).toBeGreaterThan(3.6);
    expect(Math.max(...out) - Math.min(...out)).toBeLessThan(4.2);
  });

  test('an open tip shows a little hum', () => {
    const net = new Network();
    const out = connect(net, 'p', flat, 'wired', dc);
    const values = sweep(drive(net.respond(out), { 'p.pickup': HUM.pickup }), 0, 1e-4, 1000).map((v) => v * 10);
    expect(Math.max(...values)).toBeGreaterThan(0.01);
    expect(Math.max(...values)).toBeLessThan(0.1);
  });
});

describe('filter board', () => {
  test('two probes read half the power and 45 degrees at the cutoff', () => {
    const freq = 1 / (tau * 1600 * 10e-9);
    const at = (tip: string, other: string) => {
      const net = new Network().source('in', 'source').resistor('source', 'input', OUTPUT_RESISTANCE)
        .resistor('input', 'filtered', 1600).capacitor('filtered', 'gnd', 10e-9);
      load(net, 'q', flat, other);
      const wave = output({ shape: 'sine', freq, ampl: 2, offset: 0, duty: 0.5 });
      return drive(net.respond(connect(net, 'p', flat, 'wired', dc, tip)), { in: wave }).sines[0]!;
    };
    const [input, filtered] = [at('input', 'filtered'), at('filtered', 'input')];
    expect(filtered.ampl / input.ampl).toBeCloseTo(Math.SQRT1_2, 2);
    expect(((filtered.phase - input.phase) * 360) / tau).toBeCloseTo(-45, 0);
    // The generator output drops a little under the load of the filter.
    expect(input.ampl * 10).toBeGreaterThan(0.95);
    expect(input.ampl * 10).toBeLessThan(1);
  });
});

describe('brute force', () => {
  test.each([
    ['10x', {}],
    ['10x, trimmed wrong', { probe: { ten: true, trim: 0.22 } }],
    ['1x', { probe: straight }],
    ['1x, AC, limit', { probe: straight, front: { coupling: 'AC', limit: true } }],
  ] as [string, Setup][])('%s matches direct integration of a pulse', (_, setup) => {
    const { net, out, responses } = bench(setup);
    const wave = levels([[5e-9, 3.3], [105e-9, 0]], 2e-9, { before: 0 });
    const exact = integrate(net, { in: wave }, out, 1e-11, 30000);
    const ours = sample(drive(responses, { in: wave }), instant(0), 1e-11, new Float64Array(30000));
    const size = setup.probe?.ten === false ? 3.3 : 0.33;
    expect(Math.max(...ours.map((v, k) => Math.abs(v - exact[k]!)))).toBeLessThan(size * 2e-4);
  });

  test('every setup gives a stable response', () => {
    for (const ten of [true, false]) for (const trim of [-0.25, 0, 0.25]) for (const ground of ['wired', 'floating'] as const) {
      for (const coupling of ['DC', 'AC'] as const) for (const limit of [true, false]) for (const ohms of [1, 50, 1600, 1e6]) {
        for (const { modes } of bench({ probe: { ten, trim }, ground, front: { coupling, limit }, ohms }).responses.values()) {
          for (const { pole } of modes) expect(pole.re).toBeLessThan(0);
        }
      }
    }
  });
});
