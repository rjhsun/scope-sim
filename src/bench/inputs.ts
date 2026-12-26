import { Network } from '../circuit/network';
import type { Response } from '../circuit/network';
import { HUM, PARTS, connect, load } from '../circuit/probe';
import type { FrontEnd } from '../circuit/probe';
import { drive, inverted } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { wiringOf } from './bench';
import type { Bench } from './bench';
import type { Push } from './button';
import { pointAt } from './boards';
import { CIRCUITS } from './circuits';

/** The channel settings that change what the scope receives. */
export type Front = FrontEnd & { invert: boolean };
const EXT: Front = { coupling: 'DC', limit: false, invert: false };

/** Resistance of the wires between two clips, in ohms. */
const TIE = 0.5;

const solved = new Map<string, Map<string, Response>>();
const driven = new Map<string, Signal>();

/** Remember a result. Turning one knob then leaves the other inputs alone. */
function once<T>(store: Map<string, T>, key: string, make: () => T): T {
  let value = store.get(key);
  if (value === undefined) {
    if (store.size > 100) store.clear();
    store.set(key, value = make());
  }
  return value;
}

/** Whether the ground wire of a probe shows what the converter radiates. The rectifier is too large a signal to notice it. */
function switching(bench: Bench, index: number): boolean {
  const { tip } = bench.probes[index]!;
  if (bench.shorted !== null || tip === null) return false;
  const { node, place } = pointAt(tip);
  return place === 'Power' && node !== 'rectifier' && wiringOf(bench, index).earth === 'gnd';
}

/** What CH1 to CH4 and EXT receive. */
export function inputsFor(bench: Bench, fronts: readonly Front[], pushes: readonly Push[] = []): Signal[] {
  const wirings = bench.probes.map((_, i) => wiringOf(bench, i));
  const { unknowns } = bench;
  return bench.probes.map(({ ten, trim }, index) => {
    const { coupling, limit, invert } = fronts[index] ?? EXT;
    const { tip, ground, back, earth, loose, tied } = wirings[index]!;
    // A ground wire near the converter picks up its switching, even with the tip on ground.
    const near = switching(bench, index);
    const circuits = [...new Set([tip, earth, ...tied, near ? 'switch' as const : null].flatMap((node) => (node === null || node === 'gnd' ? [] : [CIRCUITS[node]])))];
    // Other probes load the same circuits.
    const others = bench.probes.flatMap((other, i) => {
      const at = wirings[i]!.tip;
      return i !== index && at !== null && at !== 'gnd' && circuits.includes(CIRCUITS[at]) ? [{ at, ten: other.ten, trim: other.ten ? other.trim : 0 }] : [];
    });

    const setup = JSON.stringify([circuits.map(({ name }) => name), tip, ten, ten ? trim : 0, ground, back, earth, tied, coupling, limit, near, others, unknowns]);
    const responses = once(solved, setup, () => {
      const net = new Network();
      for (const circuit of circuits) circuit.build(net, unknowns);
      for (const node of tied) net.resistor(node, earth, TIE);
      // The supply of a loose board leaks to earth, and its own ground moves with it.
      if (loose) net.resistor(earth, 'gnd', PARTS.leakResistance).capacitor(earth, 'gnd', PARTS.leakCapacitance);
      others.forEach((other, i) => load(net, `other${i}`, other, other.at, earth));
      if (near) net.capacitor('switch', 'field', PARTS.fieldCapacitance).resistor('field', 'gnd', PARTS.fieldResistance);
      return net.respond(connect(net, 'probe', { ten, trim }, ground, { coupling, limit }, tip ?? undefined, back, near ? 'field' : undefined));
    });
    const controls = { generator: bench.generator, pushes, unknowns };
    return once(driven, JSON.stringify([setup, circuits.map(({ uses }) => uses && controls[uses]), invert]), () => {
      const signal = drive(responses, {
        ...Object.assign({}, ...circuits.map((circuit) => circuit.waves(controls))),
        ...(tip === null ? { 'probe.pickup': HUM.pickup } : {}),
        ...(ground === 'floating' ? { 'probe.float': HUM.float } : {}),
      });
      return invert ? inverted(signal) : signal;
    });
  });
}
