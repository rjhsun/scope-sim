import type { Network } from '../circuit/network';
import { PARTS } from '../circuit/probe';
import { tau } from '../circuit/complex';
import { bits, levels, polyline, pulses, sine, steady, sum, triangle } from '../signals/wave';
import type { Point, Wave } from '../signals/wave';
import { between } from '../signals/time';
import type { Push } from './button';
import { OUTPUT_RESISTANCE, output, sync } from './generator';
import type { Generator } from './generator';
import type { Unknowns } from './unknowns';

export type Node =
  | 'input' | 'rc' | 'buffer' | 'divider' | 'sync' | 'comp'
  | 'clock' | 'pwm' | 'data' | 'ready' | 'button'
  | 'rectifier' | 'switch' | 'rail'
  | 'mysteryA' | 'mysteryB' | 'mysteryC' | 'mysteryD';

/** What the sources depend on, besides fixed values. */
export interface Controls {
  generator: Generator;
  pushes: readonly Push[];
  unknowns: Unknowns;
}

export interface Circuit {
  name: string;
  build: (net: Network, unknowns: Unknowns) => void;
  waves: (controls: Controls) => Record<string, Wave>;
  /** The control that changes the waves, besides hidden values. */
  uses?: keyof Controls;
  /** Whether it can deliver enough current to shut its board down. */
  supply?: true;
}

/**
 * Period of each clock beside an exact one, which the scope has. Separate instruments therefore drift past each other,
 * and a fast clock on a slow time scale shows a slow alias.
 */
const TERMINAL = 1 + 30e-6;
const MCU = 1 + 13e-6;
const CONVERTER = 1.004;
const MYSTERY = 1 - 17e-6;

/** An output with some resistance and nothing else around it. */
const driver = (node: Node, ohms: number, wave: Wave | ((controls: Controls) => Wave), uses?: keyof Controls): Circuit => ({
  name: node,
  build: (net) => { net.source(`${node}.source`, `${node}.inside`).resistor(`${node}.inside`, node, ohms); },
  waves: (controls) => ({ [`${node}.source`]: typeof wave === 'function' ? wave(controls) : wave }),
  ...(uses ? { uses } : {}),
});

// ---------------------------------------------------------------- Filter board

/** The generator is always wired to this board. */
const filter: Circuit = {
  name: 'filter',
  build: (net, { capacitor = 10e-9 }) => {
    net.source('generator', 'inside').resistor('inside', 'input', OUTPUT_RESISTANCE)
      .resistor('input', 'rc', 1600).capacitor('rc', 'gnd', capacitor)
      .amplifier('gain', 'rc', 'gnd', 2).resistor('gain', 'buffer', 50)
      .resistor('buffer', 'divider', 1e6).resistor('divider', 'gnd', 1e6).capacitor('divider', 'gnd', 3e-12);
  },
  waves: ({ generator }) => ({ generator: output(generator) }),
  uses: 'generator',
};

// ---------------------------------------------------------------- Digital board

const LOGIC = 3.3;
const logic = { low: 0, high: LOGIC };
/** Three characters at 115200 baud. */
const DATA = '0101001101' + '0110010101' + '0001101001';
const BIT_TIME = 8.68e-6 * MCU;
/** One cycle in this many carries an extra pulse. */
export const GLITCH = { every: 199, at: 0.7e-6, width: 40e-9 };

function ready({ unknowns: { glitch = GLITCH.width } }: Controls): Wave {
  const period = 1e-6 * MCU;
  const changes: Point[] = [];
  for (let i = 0; i < GLITCH.every; i++) {
    const start = i * period + 1e-8;
    changes.push([start, LOGIC], [start + period / 2, 0]);
    if (i === 0) changes.push([start + GLITCH.at, LOGIC], [start + GLITCH.at + glitch, 0]);
  }
  return levels(changes, 4e-9, { period: GLITCH.every * period });
}

/** Contacts bounce on the way down and on the way up. */
export const BOUNCES = [0, 1.1e-4, 1.8e-4, 4.2e-4, 5e-4, 9.3e-4, 9.8e-4];
const RELEASE = [0, 9e-5, 1.6e-4];
function button({ pushes, unknowns: { bounce = 1 } }: Controls): Wave {
  const [first] = pushes;
  if (!first) return steady(LOGIC);
  const times = pushes.flatMap(({ down, up }) => {
    const [from, to] = [between(first.down, down), up && between(first.down, up)];
    return [...BOUNCES.map((t) => from + t * bounce), ...(to === null ? [] : RELEASE.map((t) => to + t * bounce))];
  });
  return levels(times.map((t, i): Point => [t, i % 2 ? LOGIC : 0]), 1e-7, { before: LOGIC, start: first.down });
}

// ---------------------------------------------------------------- Power board

/** A bridge rectifier into a large capacitor. The capacitor follows the peaks and drains in between. */
function rectified(): Wave {
  const [peak, farads, amps] = [12.6, 2.2e-3, 0.42];
  const period = 1 / (2 * PARTS.mains);
  const [points, fine] = [100, 40];
  const step = period / points / fine;
  const cycle: Point[] = [];
  let volts = peak;
  // The second time around the start no longer matters.
  for (let i = 0; i < 2 * points * fine; i++) {
    if (i >= points * fine && i % fine === 0) cycle.push([(i / fine - points) * (period / points), volts]);
    volts = Math.max(Math.abs(peak * Math.sin(tau * PARTS.mains * (i + 1) * step)), volts - (amps / farads) * step);
  }
  return polyline(cycle, period);
}

/** A buck converter. Stray inductance rings at its switch, and the output capacitor is not ideal. */
const converter: Circuit = {
  name: 'converter',
  supply: true,
  build: (net, { resistance = 0.01 }) => {
    net.source('bridge', 'bridge').inductor('bridge', 'switch', 50e-9).resistor('bridge', 'switch', 25).capacitor('switch', 'gnd', 560e-12)
      .inductor('switch', 'coil', 10e-6).resistor('coil', 'rail', 0.05).resistor('switch', 'winding', 50).capacitor('winding', 'rail', 20e-12)
      .resistor('rail', 'plate', resistance).inductor('plate', 'inner', 3e-9).capacitor('inner', 'gnd', 100e-6)
      .resistor('rail', 'gnd', 5);
  },
  waves: () => ({ bridge: pulses({ period: 1e-5 * CONVERTER, width: 4.2e-6 * CONVERTER, low: 0, high: 12, rise: 8e-9 }) }),
};

// ---------------------------------------------------------------- Mystery board

/** Eight cycles of a sine, then silence. Straight pieces stay within 0.3 percent of the curve. */
function toneBurst(): Wave {
  const [freq, cycles, perCycle] = [16e3 / MYSTERY, 8, 40];
  const points = Array.from({ length: cycles * perCycle + 1 }, (_, i): Point => [i / perCycle / freq, 1.2 * Math.sin((tau * (i % perCycle)) / perCycle)]);
  return polyline(points, 2e-3 * MYSTERY);
}

// ---------------------------------------------------------------- Every node

export const CIRCUITS: Record<Node, Circuit> = {
  input: filter,
  rc: filter,
  buffer: filter,
  divider: filter,
  sync: driver('sync', OUTPUT_RESISTANCE, ({ generator }) => sync(generator), 'generator'),
  comp: driver('comp', 1000, pulses({ period: 1e-3 * TERMINAL, width: 5e-4 * TERMINAL, low: 0, high: 2.5, rise: 5e-7 })),
  clock: driver('clock', 25, pulses({ period: 1e-7 * MCU, width: 5e-8 * MCU, ...logic, rise: 2e-9 })),
  pwm: driver('pwm', 25, ({ unknowns: { rise = 5e-9 } }) => pulses({ period: 5e-5 * MCU, width: 1.75e-5 * MCU, ...logic, rise })),
  data: driver('data', 25, ({ unknowns: { burst } }) => bits(burst?.pattern ?? DATA, burst?.bitTime ?? BIT_TIME, 1e-8, { ...logic, period: 1e-3 * MCU })),
  ready: driver('ready', 25, ready),
  button: driver('button', 1000, button, 'pushes'),
  rectifier: { ...driver('rectifier', 0.2, rectified()), supply: true },
  switch: converter,
  rail: converter,
  mysteryA: driver('mysteryA', 50, ({ unknowns: { wave } }) => (wave ? output(wave) : sum(steady(0.6), triangle(0.7, MYSTERY / 3200)))),
  mysteryB: driver('mysteryB', 50, ({ unknowns: { tones } }) => (tones ? sum(sine(1, tones.large), sine(10 ** (-tones.below / 20), tones.small)) : sum(sine(1, 20e3 / MYSTERY), sine(0.05, 26e3 / MYSTERY)))),
  mysteryC: driver('mysteryC', 50, ({ unknowns: { fast } }) => (fast ? sine(1.5, fast) : pulses({ period: 4e-6 * MYSTERY, width: 0.48e-6 * MYSTERY, low: -0.4, high: 1.4, rise: 2e-8 }))),
  mysteryD: driver('mysteryD', 50, toneBurst()),
};
