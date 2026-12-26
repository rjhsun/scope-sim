import { describe, expect, test } from 'vitest';
import { magnitude, tau } from '../src/circuit/complex';
import { eigenvalues } from '../src/circuit/matrix';
import { Network, gainAt } from '../src/circuit/network';
import { drive, sample, through, valueAt } from '../src/circuit/signal';
import { instant } from '../src/signals/time';
import { polyline, pulses, sine, steady, sum } from '../src/signals/wave';
import type { Wave } from '../src/signals/wave';
import { integrate, random } from './support';

const only = (net: Network, node: string) => net.respond(node).get('in')!;
const lowPass = (ohms: number, farads: number) => new Network().source('in', 'a').resistor('a', 'b', ohms).capacitor('b', 'gnd', farads);

describe('eigenvalues', () => {
  test('finds known values', () => {
    const sorted = (a: number[][]) => eigenvalues(a).sort((x, y) => x.re - y.re || x.im - y.im);
    expect(sorted([[2, 0], [0, 3]]).map(({ re }) => re)).toEqual([2, 3]);
    const turn = sorted([[0, -5], [5, 0]]);
    expect(turn.map(({ im }) => im)).toEqual([expect.closeTo(-5, 12), expect.closeTo(5, 12)]);
    // Companion matrix of (x − 1)(x − 2)(x − 3)(x − 4)
    const four = sorted([[10, -35, 50, -24], [1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]);
    four.forEach(({ re, im }, i) => { expect(re).toBeCloseTo(i + 1, 9); expect(im).toBeCloseTo(0, 9); });
  });

  test('keeps the trace of random matrices', () => {
    const next = random(1);
    for (let n = 1; n <= 16; n++) {
      const a = Array.from({ length: n }, () => Array.from({ length: n }, () => next() - 0.5));
      const found = eigenvalues(a);
      expect(found).toHaveLength(n);
      expect(found.reduce((total, { re }) => total + re, 0)).toBeCloseTo(a.reduce((total, row, i) => total + row[i]!, 0), 9);
      expect(found.reduce((total, { im }) => total + im, 0)).toBeCloseTo(0, 9);
    }
  });
});

describe('formulas', () => {
  test('RC low pass', () => {
    const response = only(lowPass(1600, 10e-9), 'b');
    expect(response.modes).toHaveLength(1);
    expect(response.modes[0]!.pole.re).toBeCloseTo(-62500, 3);
    const cutoff = gainAt(response, 62500 / tau);
    expect(magnitude(cutoff)).toBeCloseTo(Math.SQRT1_2, 9);
    expect(Math.atan2(cutoff.im, cutoff.re)).toBeCloseTo(-Math.PI / 4, 9);
  });

  test('a single step charges a capacitor', () => {
    const signal = through(polyline([[0, 0], [0, 5]]), only(lowPass(1000, 1e-6), 'b'));
    expect(valueAt(signal, instant(-1))).toBe(0);
    for (const t of [0, 1e-4, 1e-3, 5e-3, 1]) expect(valueAt(signal, instant(t))).toBeCloseTo(5 * (1 - Math.exp(-t / 1e-3)), 9);
  });

  test('a square wave through RC settles to its steady state', () => {
    // Between jumps of ±1 V every half period, the ends sit at ±tanh(T / 4RC).
    const half = 0.7e-3;
    const signal = through(polyline([[0, 1], [half, 1], [half, -1], [2 * half, -1]], 2 * half), only(lowPass(1000, 1e-6), 'b'));
    const end = Math.tanh(half / 2e-3);
    expect(valueAt(signal, instant(0))).toBeCloseTo(-end, 9);
    expect(valueAt(signal, instant(half))).toBeCloseTo(end, 9);
    expect(valueAt(signal, instant(2e-4))).toBeCloseTo(1 - (1 + end) * Math.exp(-0.2), 9);
  });

  test('a series RLC circuit rings', () => {
    const [R, L, C] = [20, 1e-6, 1e-9];
    const net = new Network().source('in', 'a').resistor('a', 'b', R).inductor('b', 'c', L).capacitor('c', 'gnd', C);
    const signal = through(polyline([[0, 0], [0, 1]]), only(net, 'c'));
    const damping = R / (2 * L);
    const ring = Math.sqrt(1 / (L * C) - damping ** 2);
    for (const t of [0, 3e-8, 1e-7, 4.5e-7, 2e-6]) {
      const exact = 1 - Math.exp(-damping * t) * (Math.cos(ring * t) + (damping / ring) * Math.sin(ring * t));
      expect(valueAt(signal, instant(t))).toBeCloseTo(exact, 8);
    }
  });

  test('critical damping has two equal poles and still works', () => {
    const [L, C] = [1e-6, 1e-9];
    const R = 2 * Math.sqrt(L / C);
    const net = new Network().source('in', 'a').resistor('a', 'b', R).inductor('b', 'c', L).capacitor('c', 'gnd', C);
    const signal = through(polyline([[0, 0], [0, 1]]), only(net, 'c'));
    const rate = R / (2 * L);
    for (const t of [1e-8, 5e-8, 2e-7]) expect(valueAt(signal, instant(t))).toBeCloseTo(1 - Math.exp(-rate * t) * (1 + rate * t), 4);
  });

  test('a high pass removes the offset and tilts a slow square wave', () => {
    const net = new Network().source('in', 'a').capacitor('a', 'b', 1e-6).resistor('b', 'gnd', 1e4);
    const wave = sum(steady(7), pulses({ period: 10e-3, width: 5e-3, low: 0, high: 2, rise: 1e-9 }));
    const signal = through(wave, only(net, 'b'));
    const out = sample(signal, instant(0), 1e-6, new Float64Array(10000));
    expect(out.reduce((a, b) => a + b, 0) / out.length).toBeCloseTo(0, 3);
    expect(out[4900]! / out[100]!).toBeCloseTo(Math.exp(-4800e-6 / 1e-2), 6);
  });

  test('an amplifier isolates two stages', () => {
    const net = lowPass(1000, 1e-9).amplifier('c', 'b', 'gnd', 2).resistor('c', 'd', 1000).capacitor('d', 'gnd', 3e-9);
    const gain = gainAt(only(net, 'd'), 1e5);
    const x = tau * 1e5 * 1e-6;
    expect(magnitude(gain)).toBeCloseTo(2 / Math.sqrt((1 + x ** 2) * (1 + 9 * x ** 2)), 9);
  });

  test('sources add up', () => {
    const net = new Network().source('one', 'a').source('two', 'b').resistor('a', 'c', 1000).resistor('b', 'c', 3000);
    const signal = drive(net.respond('c'), { one: steady(4), two: sine(4, 50) });
    expect(valueAt(signal, instant(0.005))).toBeCloseTo(3 + 1, 9);
  });

  test('names what is missing', () => {
    expect(() => lowPass(1, 1).respond('z')).toThrow('no node z');
    expect(() => drive(lowPass(1, 1e-6).respond('b'), { other: steady(1) })).toThrow('no source other');
  });
});

describe('brute force', () => {
  test('random circuits match direct integration', () => {
    const next = random(3);
    const between = (low: number, high: number) => low * (high / low) ** next();
    for (let round = 0; round < 40; round++) {
      // A ladder with random parts, rates near 1e6 to 1e8 per second and one coil.
      const net = new Network().source('in', 'n0');
      const stages = 2 + (round % 4);
      for (let i = 0; i < stages; i++) {
        net.resistor(`n${i}`, `n${i + 1}`, between(50, 5000)).capacitor(`n${i + 1}`, 'gnd', between(1e-11, 1e-9));
        if (i === 1) net.inductor(`n${i + 1}`, 'x', between(1e-7, 1e-5)).resistor('x', 'gnd', between(30, 3000));
        if (i === 2) net.capacitor('n0', `n${i + 1}`, 2e-11);
      }
      const wave: Wave = polyline([[0, 0], [1e-7, 0], [2e-7, 1], [6e-7, 1], [6.5e-7, -0.5], [1.2e-6, 0]]);
      const end = `n${stages}`;
      const step = 2.5e-10;
      const exact = integrate(net, { in: wave }, end, step, 8000);
      const ours = sample(drive(net.respond(end), { in: wave }), instant(0), step, new Float64Array(8000));
      const error = Math.max(...ours.map((v, k) => Math.abs(v - exact[k]!)));
      expect(error, `round ${round}`).toBeLessThan(2e-4);
    }
  });

  test('a repeating wave matches a long run from rest', () => {
    const net = new Network().source('in', 'a').resistor('a', 'b', 1000).capacitor('b', 'gnd', 2e-10).inductor('b', 'c', 2e-5).resistor('c', 'gnd', 200);
    const wave = pulses({ period: 1e-6, width: 3e-7, low: 0, high: 5, rise: 2e-8 });
    const exact = integrate(net, { in: wave }, 'c', 2.5e-10, 40000);
    const ours = sample(drive(net.respond('c'), { in: wave }), instant(0), 2.5e-10, new Float64Array(40000));
    for (let k = 36000; k < 40000; k += 13) expect(ours[k]).toBeCloseTo(exact[k]!, 3);
  });
});
