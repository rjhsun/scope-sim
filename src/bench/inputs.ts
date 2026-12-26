import { Network } from '../circuit/network';
import type { Response } from '../circuit/network';
import { HUM, connect } from '../circuit/probe';
import type { FrontEnd } from '../circuit/probe';
import { drive, inverted } from '../circuit/signal';
import type { Signal } from '../circuit/signal';
import { OUTPUT_RESISTANCE, output, sync } from './generator';
import type { Generator } from './generator';

/** The channel settings that change what the scope receives. */
type Front = FrontEnd & { invert: boolean };

const solved = new Map<string, Map<string, Response>>();
const driven = new Map<string, Signal>();

const PROBE = { ten: true, trim: 0 };
const TERMINALS = { output, sync };

/** Remember a result. Turning one knob then leaves the other inputs alone. */
function once<T>(store: Map<string, T>, key: string, make: () => T): T {
  let value = store.get(key);
  if (value === undefined) {
    if (store.size > 100) store.clear();
    store.set(key, value = make());
  }
  return value;
}

/**
 * What each input of the scope sees. Until the boards arrive, CH1 is on the generator output,
 * CH2 is on its sync output, and the other probes touch nothing.
 */
export function inputsFor(generator: Generator, fronts: readonly Front[]): Signal[] {
  const input = (terminal: keyof typeof TERMINALS | null, { coupling, limit, invert }: Front): Signal => {
    const front = `${coupling} ${limit}`;
    const responses = once(solved, `${terminal ? 'wired' : 'open'} ${front}`, () => {
      const net = new Network();
      if (terminal) net.source('generator', 'inside').resistor('inside', 'tip', OUTPUT_RESISTANCE);
      return net.respond(connect(net, 'probe', PROBE, terminal ? 'spring' : 'shared', { coupling, limit }, terminal ? 'tip' : undefined));
    });
    const wave = terminal ? `${terminal} ${JSON.stringify(generator)}` : 'open';
    return once(driven, `${wave} ${front} ${invert}`, () => {
      const signal = drive(responses, terminal ? { generator: TERMINALS[terminal](generator) } : { 'probe.pickup': HUM.pickup });
      return invert ? inverted(signal) : signal;
    });
  };
  return [input('output', fronts[0]!), input('sync', fronts[1]!), input(null, fronts[2]!), input(null, fronts[3]!), input(null, { coupling: 'DC', limit: false, invert: false })];
}
