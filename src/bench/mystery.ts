import { spread, whole } from '../random';
import type { Random } from '../random';
import { levels, polyline, sine, sum } from '../signals/wave';
import type { Point, Wave } from '../signals/wave';

/** Two tones. The small one is a number of decibels below the large one. */
export interface Tones { large: number; small: number; below: number }

/** What the four points of the Mystery board carry. */
export interface Mystery {
  /** A carrier whose strength follows a slow tone, as in AM radio. */
  radio: { carrier: number; tone: number; depth: number; ampl: number };
  tones: Tones;
  /** Pulses whose width swells and shrinks, as from a lamp that breathes. The sweep is a whole number of pulses. */
  lamp: { freq: number; sweep: number; high: number };
  /** Some cycles of a sine, then silence. */
  burst: { freq: number; cycles: number; repeat: number };
}

export const USUAL: Mystery = {
  radio: { carrier: 5e4, tone: 500, depth: 0.6, ampl: 1 },
  tones: { large: 2e4, small: 2.6e4, below: 26 },
  lamp: { freq: 150, sweep: 225, high: 3.3 },
  burst: { freq: 1.6e4, cycles: 8, repeat: 2e-3 },
};

export function drawTones(random: Random): Tones {
  const large = spread(random, 1.5e4, 2.5e4);
  return { large, small: spread(random, 1.2 * large, 1.9 * large), below: 20 + Math.round(random() * 140) / 10 };
}

/** New values, so there is always something to find. */
export function drawMystery(random: Random): Mystery {
  const lamp = spread(random, 80, 250);
  const [freq, cycles] = [spread(random, 5e3, 5e4), whole(random, 4, 12)];
  return {
    radio: { carrier: spread(random, 3e4, 3e5), tone: spread(random, 200, 1500), depth: 0.4 + whole(random, 0, 8) / 20, ampl: spread(random, 0.5, 1.5) },
    tones: drawTones(random),
    lamp: { freq: lamp, sweep: Math.round(lamp * spread(random, 1, 2.5)), high: 2 + whole(random, 0, 30) / 10 },
    burst: { freq, cycles, repeat: (cycles / freq) * spread(random, 3, 8) },
  };
}

export const twoTones = ({ large, small, below }: Tones): Wave => sum(sine(1, large), sine(10 ** (-below / 20), small));

/** The strength peaks where all three sines peak together. */
export function radio({ carrier, tone, depth, ampl }: Mystery['radio']): Wave {
  const up = Math.PI / 2;
  return sum(sine(ampl, carrier, up), ...[carrier - tone, carrier + tone].map((freq) => sine((ampl * depth) / 2, freq, up)));
}

/** The width runs from 20 to 80 percent of a cycle and back. */
export function lamp({ freq, sweep, high }: Mystery['lamp']): Wave {
  const period = 1 / freq;
  return levels(Array.from({ length: sweep }, (_, i): Point[] => {
    const width = period * (0.5 - 0.3 * Math.cos((2 * Math.PI * i) / sweep));
    return [[i * period, high], [i * period + width, 0]];
  }).flat(), 1e-6, { period: sweep * period });
}

/** Straight pieces stay within 0.3 percent of the curve. */
export function burst({ freq, cycles, repeat }: Mystery['burst']): Wave {
  const perCycle = 40;
  return polyline(Array.from({ length: cycles * perCycle + 1 }, (_, i): Point => [i / perCycle / freq, 1.2 * Math.sin((2 * Math.PI * (i % perCycle)) / perCycle)]), repeat);
}
