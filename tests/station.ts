import { expect, test } from 'vitest';
import { PushButton } from '../src/bench/button';
import { inputsFor } from '../src/bench/inputs';
import { CHALLENGES } from '../src/challenges/challenges';
import type { Task } from '../src/challenges/challenges';
import { judge } from '../src/challenges/judge';
import type { Verdict } from '../src/challenges/judge';
import type { MeasureType } from '../src/scope/measure';
import type { Trace } from '../src/scope/record';
import { Scope } from '../src/scope/scope';
import type { Frame } from '../src/scope/scope';
import { defaults } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { instant, later } from '../src/signals/time';
import { benchWith } from './lab';
import { random } from './support';

/** A learner at the bench. It sees only what the scope shows. */
export class Station {
  settings: Settings = defaults();
  bench = benchWith('Filter');
  time = instant(100);
  button = new PushButton();
  scope: Scope | null = null;
  frame!: Frame;
  traces: Trace[] = [];

  constructor(public task: Task) {
    this.settings.memory = 1e4;
    this.settings.channels.forEach((channel) => { channel.ratio = 10; });
  }

  /** Put probes on points of a board. Trimmers are right. */
  connect(board: Parameters<typeof benchWith>[0], ...probes: Parameters<typeof benchWith>[1][]): void {
    this.bench = { ...benchWith(board, ...probes), unknowns: this.task.unknowns };
  }
  run(seconds: number, ticks = 3): void {
    const inputs = inputsFor(this.bench, this.settings.channels, this.button.update(this.bench.presses, this.bench.held, this.time));
    if (this.scope) this.scope.set(structuredClone(this.settings), inputs); else this.scope = new Scope(structuredClone(this.settings), inputs, this.time);
    for (let i = 0; i < ticks; i++) this.step(seconds / ticks);
  }
  private step(seconds: number): void {
    this.time = later(this.time, seconds);
    this.frame = this.scope!.frame(this.time);
    if (this.frame.traces) this.traces = this.frame.traces;
  }
  autoScale(): void {
    this.run(0.1);
    this.scope!.press('scale');
    this.step(0.01);
    if (this.frame.scaled && !Array.isArray(this.frame.scaled)) this.settings = this.frame.scaled;
  }
  read(type: MeasureType, source = 0, to: number | null = null): number {
    this.settings.measures = [{ type, source, to }];
    this.run(0.3, 2);
    return this.frame.readings[0]!.value;
  }
  check(...answers: (string | number)[]): Verdict {
    if (this.task.inspect) return this.task.inspect(this.bench);
    return judge(this.task.fields, answers.map(String), { bench: this.bench, fronts: this.settings.channels, rate: this.frame.rate, holdoff: this.settings.trigger.holdoff });
  }
}

/** Times where the newest trace of a channel crosses a level in volts at the input. */
export function crossings({ settings, traces }: Station, level: number): number[] {
  const { scale, pos } = settings.channels[0]!;
  const { low, high, from, step } = traces.findLast(({ channel }) => channel === 0)!;
  const found: number[] = [];
  const value = (i: number) => (((low[i]! + (high ?? low)[i]!) / 2) - pos) * scale - level;
  for (let i = 1; i < low.length; i++) {
    const [a, b] = [value(i - 1), value(i)];
    if ((a < 0) !== (b < 0)) found.push(((from + (i - 1 + a / (a - b)) * step) - 0.5) * 10 * settings.tdiv + settings.delay);
  }
  return found;
}

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env;
/** Set DRAWS to 1000 before a release. */
const DRAWS = Number(env?.DRAWS ?? 25);

/** Solve a challenge again and again with new values. */
export function solves(number: number, solve: (station: Station) => (string | number)[]): void {
  test(`challenge ${number}, ${CHALLENGES[number - 1]!.title}, can be solved`, { timeout: 600000 }, () => {
    const next = random(number);
    for (let i = 0; i < DRAWS; i++) {
      const station = new Station(CHALLENGES[number - 1]!.draw(next));
      const answers = solve(station);
      const { good, text } = station.check(...answers);
      expect(good, `draw ${i}, ${text} Answered ${answers.join(', ')} for ${JSON.stringify(station.task.fields.map(({ truth }) => truth))} from ${JSON.stringify(station.task.unknowns)}`).toBe(true);
    }
  });
}
