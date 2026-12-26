import { Network } from '../circuit/network';
import type { Response } from '../circuit/network';
import { HUM, connect, load } from '../circuit/probe';
import type { FrontEnd } from '../circuit/probe';
import { drive, inverted } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import type { Instant } from '../signals/time';
import { groundOf, nodeAt } from './bench';
import type { Bench } from './bench';
import { CIRCUITS } from './circuits';

/** The channel settings that change what the scope receives. */
export type Front = FrontEnd & { invert: boolean };
const EXT: Front = { coupling: 'DC', limit: false, invert: false };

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

/** What CH1 to CH4 and EXT receive. The button starts its event at the moment pressed. */
export function inputsFor(bench: Bench, fronts: readonly Front[], pressed: Instant | null = null): Signal[] {
  return bench.probes.map(({ ten, trim, tip }, index) => {
    const { coupling, limit, invert } = fronts[index] ?? EXT;
    const node = tip === null ? null : nodeAt(bench, tip);
    const circuit = node === null || node === 'gnd' ? null : CIRCUITS[node];
    const ground = groundOf(bench, index);
    // Other probes load the same circuit.
    const others = circuit ? bench.probes.flatMap((other, i) => {
      const at = other.tip === null || i === index ? 'gnd' : nodeAt(bench, other.tip);
      return at !== 'gnd' && CIRCUITS[at] === circuit ? [{ at, ten: other.ten, trim: other.ten ? other.trim : 0 }] : [];
    }) : [];

    const setup = JSON.stringify([circuit?.name, node, ten, ten ? trim : 0, ground, coupling, limit, others]);
    const responses = once(solved, setup, () => {
      const net = new Network();
      circuit?.build(net);
      others.forEach((other, i) => load(net, `other${i}`, other, other.at));
      return net.respond(connect(net, 'probe', { ten, trim }, ground, { coupling, limit }, node ?? undefined));
    });
    const controls = { generator: bench.generator, pressed };
    return once(driven, JSON.stringify([setup, circuit?.uses && controls[circuit.uses], invert]), () => {
      const signal = drive(responses, {
        ...circuit?.waves(controls),
        ...(node === null ? { 'probe.pickup': HUM.pickup } : {}),
        ...(ground === 'floating' ? { 'probe.float': HUM.float } : {}),
      });
      return invert ? inverted(signal) : signal;
    });
  });
}
