import { tau } from './complex';
import type { Network } from './network';
import { sine, sum } from '../signals/wave';
import type { Wave } from '../signals/wave';

export interface Probe {
  /** The switch on the probe. */
  ten: boolean;
  /** Error of the compensation trimmer, as the extra gain at high frequency. 0 is flat. */
  trim: number;
}

/**
 * How current returns to the board.
 * lead and spring clip next to the tip. shared goes through the scope and the ground of another probe
 * or of the generator. floating has no wire back at all.
 */
export type Ground = 'lead' | 'spring' | 'shared' | 'floating';

export interface FrontEnd {
  coupling: 'DC' | 'AC';
  /** Turns on the 20 MHz limit. */
  limit: boolean;
}

/** Typical parts of an entry level scope and its probes, in ohms, farads, henries and hertz. */
export const PARTS = {
  mains: 60,
  /** Damps the ground wire at the tip of a 10x probe. */
  tipDamping: 25,
  tipResistance: 9e6,
  tipCapacitance: 14e-12,
  cableCapacitance: 95e-12,
  /** Resistive wire in the cable. It damps echoes and sets the 6 MHz of a 1x probe. */
  cableResistance: 240,
  inputResistance: 1e6,
  inputCapacitance: 15e-12,
  couplingCapacitance: 16e-9,
  bandwidth: 100e6,
  limitedBandwidth: 20e6,
  /** About 10 nH for each centimeter of wire. */
  lead: 170e-9,
  spring: 15e-9,
  shield: 2e-6,
  shieldLoss: 100,
  /** An isolated supply still leaks to earth. */
  leakResistance: 50e3,
  leakCapacitance: 1e-9,
  /** Follows how fast the switch of a converter moves. The loop of a ground lead picks that up. */
  fieldCapacitance: 1e-12,
  fieldResistance: 1e3,
  /** Stray coupling from the mains wiring to an open tip. */
  pickup: 0.05e-12,
} as const;

/** Volts that each ground loop picks up for one volt of the field. A larger loop catches more. */
const LOOP: Record<Ground, number> = { lead: 0.012, spring: 0.001, shared: 0.024, floating: 0 };

/** What 60 Hz wiring adds. pickup reaches an open tip. float moves a board without a ground. */
export const HUM: { pickup: Wave; float: Wave } = {
  pickup: sine(170, PARTS.mains),
  float: sum(sine(0.4, PARTS.mains), sine(0.04, 7 * PARTS.mains)),
};

/**
 * Add a probe and the input of its channel. Leave out the tip for one that touches nothing.
 * The voltage that the scope sees appears at the node `${name}.out`.
 * An open tip needs a source for `${name}.pickup`, and a floating board one for `${name}.float`.
 * back is the point where the ground wire ends.
 * field is the node of a nearby switching field. It needs a ground wire that ends at gnd.
 */
export function connect(net: Network, name: string, probe: Probe, ground: Ground, front: FrontEnd, tip?: string, back = 'gnd', field?: string): string {
  const node = (part: string) => `${name}.${part}`;
  const [hot, cable, input, shell, out] = [tip ?? node('tip'), node('cable'), node('input'), node('shell'), node('out')];

  if (tip === undefined) net.source(node('pickup'), node('mains')).capacitor(node('mains'), hot, PARTS.pickup);

  if (probe.ten) {
    // The trimmer makes up whatever the cable and the scope input leave open.
    const wanted = PARTS.tipCapacitance * (10 / (1 + probe.trim) - 1);
    net.resistor(hot, node('divider'), PARTS.tipDamping)
      .resistor(node('divider'), cable, PARTS.tipResistance).capacitor(node('divider'), cable, PARTS.tipCapacitance)
      .capacitor(cable, shell, wanted - PARTS.inputCapacitance);
  } else net.resistor(hot, cable, PARTS.cableResistance).capacitor(cable, shell, PARTS.cableCapacitance);

  if (front.coupling === 'AC') net.capacitor(cable, input, PARTS.couplingCapacitance);
  const inside = front.coupling === 'AC' ? input : cable;
  net.resistor(inside, shell, PARTS.inputResistance).capacitor(inside, shell, PARTS.inputCapacitance);

  if (field !== undefined && LOOP[ground] && back === 'gnd') {
    back = node('loop');
    net.amplifier(back, field, 'gnd', LOOP[ground]);
  }
  if (ground === 'lead' || ground === 'spring') net.inductor(shell, back, PARTS[ground]);
  else {
    net.inductor(shell, node('earth'), PARTS.shield);
    if (ground === 'shared') net.resistor(node('earth'), back, PARTS.shieldLoss);
    else {
      net.resistor(node('earth'), node('far'), PARTS.shieldLoss).source(node('float'), node('hum'))
        .resistor(node('far'), node('hum'), PARTS.leakResistance).capacitor(node('far'), node('hum'), PARTS.leakCapacitance);
    }
  }

  const cutoff = front.limit ? PARTS.limitedBandwidth : PARTS.bandwidth;
  net.amplifier(node('buffer'), inside, shell, 1).resistor(node('buffer'), out, 1000).capacitor(out, 'gnd', 1 / (tau * 1000 * cutoff));
  return out;
}

/** Add what another probe on the same board does to a node, without its ground wire. */
export function load(net: Network, name: string, probe: Probe, tip: string, back = 'gnd'): void {
  if (probe.ten) {
    net.resistor(tip, back, PARTS.tipResistance + PARTS.inputResistance)
      .capacitor(tip, back, PARTS.tipCapacitance * (1 - (1 + probe.trim) / 10));
    return;
  }
  const far = `${name}.load`;
  net.resistor(tip, far, PARTS.cableResistance).resistor(far, back, PARTS.inputResistance)
    .capacitor(far, back, PARTS.cableCapacitance + PARTS.inputCapacitance);
}
