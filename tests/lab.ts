import { startBench } from '../src/bench/bench';
import type { Bench, BenchProbe } from '../src/bench/bench';
import type { BoardName } from '../src/bench/boards';
import type { Generator } from '../src/bench/generator';
import { through } from '../src/circuit/signal';
import type { Signal } from '../src/circuit/signal';
import type { Trace } from '../src/scope/record';
import { Scope } from '../src/scope/scope';
import type { Frame } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { instant, later } from '../src/signals/time';
import { steady } from '../src/signals/wave';
import type { Wave } from '../src/signals/wave';

/** A step through one pole. Its 10 to 90 percent time is 2.197 time constants. */
export const smooth = (rise: number) => ({ direct: 0, modes: [{ pole: { re: -2.197 / rise, im: 0 }, residue: { re: 2.197 / rise, im: 0 } }] });
export const plain = (wave: Wave): Signal => through(wave, { direct: 1, modes: [] });
const nothing = plain(steady(0));

/** CH1 on the generator output and CH2 on its sync output, both through good probes. */
export function wired(generator: Generator): Bench {
  const bench = startBench();
  bench.probes.forEach((probe, i) => Object.assign(probe, { trim: 0, tip: ['gen-out', 'gen-sync'][i] ?? null, clip: i < 2 ? 'gen-gnd' : null }));
  return { ...bench, generator };
}

/** A bench with one board and probes in given places. Trimmers are right unless a test turns them. */
export function benchWith(board: BoardName, ...probes: Partial<BenchProbe>[]): Bench {
  const bench = { ...startBench(), board };
  bench.probes = bench.probes.map((probe, i) => ({ ...probe, trim: 0, tip: null, clip: null, ...probes[i] }));
  return bench;
}

/** The settings that Auto Scale found. */
export function settingsOf(scaled: Frame['scaled']): Settings {
  if (!scaled || Array.isArray(scaled)) throw new Error(`Auto Scale found ${scaled}`);
  return scaled;
}

/** A scope with one signal on CH1, and a clock that ticks like a screen. */
export class Lab {
  time = instant(100);
  scope: Scope;
  settings: Settings;
  frame: Frame;
  traces: Trace[] = [];

  constructor(public signal: Signal, change: (settings: Settings) => void = () => {}) {
    this.settings = defaults();
    change(this.settings);
    this.scope = new Scope(structuredClone(this.settings), [signal, nothing, nothing, nothing, nothing], this.time);
    this.frame = this.run(0);
  }

  run(seconds: number, ticks = Math.max(1, Math.round(seconds * 30))): Frame {
    for (let i = 0; i < ticks; i++) {
      this.time = later(this.time, seconds / ticks);
      this.frame = this.scope.frame(this.time);
      if (this.frame.traces) this.traces = this.frame.traces;
    }
    return this.frame;
  }

  change(change: (settings: Settings) => void): void {
    change(this.settings);
    this.scope.set(structuredClone(this.settings), [this.signal, nothing, nothing, nothing, nothing]);
  }
}

/** The value of a trace at a place across the screen, in divisions. */
export function at({ from, step, low, high }: Trace, place: number): number {
  const x = (place - from) / step;
  const i = Math.min(low.length - 1, Math.max(0, Math.round(x)));
  if (high) return (low[i]! + high[i]!) / 2;
  const k = Math.min(low.length - 2, Math.max(0, Math.floor(x)));
  return low[k]! + (x - k) * (low[k + 1]! - low[k]!);
}
export const range = ({ low, high }: Trace) => Math.max(...(high ?? low)) - Math.min(...low);
