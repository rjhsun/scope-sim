import type { Signal } from '../circuit/signal';
import { PARTS } from '../circuit/probe';
import { clamp } from '../number';
import { between, later } from '../signals/time';
import type { Instant } from '../signals/time';
import { autoScale } from './autoscale';
import type { NoSignal } from './autoscale';
import { couple } from './coupling';
import { readings } from './measure';
import type { Reading } from './measure';
import { TAPS, mathView, readSamples, view } from './record';
import type { Record, Trace } from './record';
import { DIVISIONS, detail, isAcquired, isThinned, sampleRate } from './settings';
import type { Settings } from './settings';
import { eventIn, extremes, findEdge, findPulse, periodOf } from './trigger';
import type { Primed } from './trigger';

/** What reaches CH1 to CH4 and EXT, in volts at the input. */
export type Inputs = readonly Signal[];
export type Mode = 'run' | 'single' | 'stop';
/**
 * middle asks for the 50 percent level. scale is Auto Scale. reset starts over after a Default Setup.
 * restore brings back the picture from before the last scale or reset. clear empties the screen.
 */
export type Command = 'run' | 'stop' | 'single' | 'force' | 'middle' | 'scale' | 'reset' | 'restore' | 'clear';
export type State = 'Stop' | 'Wait' | 'Auto' | 'Triggered';

export interface Frame {
  state: State;
  mode: Mode;
  /** Sample rate of what is on the screen. */
  rate: number;
  /** Null when the picture has not changed. */
  traces: Trace[] | null;
  /** The same sweeps on the time scale of Zoom. Null when the picture has not changed or Zoom is off. */
  zoom: Trace[] | null;
  /** Sweeps drawn on top of each other. */
  sweeps: number;
  /** One for each measurement in the settings. */
  readings: Reading[];
  /** Whether math lacks samples of a source. A new sweep then helps. */
  mathless: boolean;
  /** The middle of the trigger signal, after the command that asks for it. */
  middle?: number;
  /** The settings that Auto Scale found, or why each channel has none. */
  scaled?: Settings | NoSignal[];
}

/** Hysteresis of the trigger, in divisions for a channel and in volts for EXT. */
const HYSTERESIS = { divisions: 0.3, ext: 0.015 };
/** Auto sweeps without a trigger after this time, or after one full screen if that takes longer. */
const PATIENCE = 0.05;
/** Time between two sweeps when the scope cannot see a trigger. */
const BUSY = 2e-5;
/** Enough to meet the crest of a slow swing in the strength of a fast tone. */
const LOOKS = 60000;
const MOST_SWEEPS = 4;
/** Samples to read for one picture. */
const MOST_SAMPLES = 4e5;
/** Time between two sets of readings, so they stay legible. */
const READING_TIME = 0.25;
const LINE: Signal = { offset: 0, sines: [{ ampl: 1, freq: PARTS.mains, phase: 0 }], runs: [] };

/** The instrument behind the panel. It lives on a clock that the caller moves forward. */
export class Scope {
  private mode: Mode = 'run';
  /** Start of the search for a trigger. */
  private cursor: Instant;
  private waitingSince: Instant;
  private primed: Primed = { below: false, above: false, opened: null };
  private pending: { at: Instant; triggered: boolean } | null = null;
  private forced = false;
  private shown: Record[] = [];
  private lastEdge: Instant | null = null;
  private fresh = true;
  private readings: Reading[] = [];
  private readAt: Instant | null = null;
  private unread = true;
  /** The running average, and what it belongs to. */
  private average: { key: string; inputs: Inputs; sweeps: number; means: (Float64Array | null)[] } | null = null;
  private count = 0;
  private middle: number | undefined;
  private scaled: Settings | NoSignal[] | undefined;
  private kept: { mode: Mode; shown: Record[] } | null = null;

  constructor(private settings: Settings, private inputs: Inputs, private now: Instant) {
    this.cursor = this.waitingSince = now;
    this.arm();
  }

  set(settings: Settings, inputs: Inputs): void {
    const timing = ({ tdiv, delay, trigger, memory, acquire }: Settings) => JSON.stringify([tdiv, delay, trigger, memory, acquire]);
    const again = timing(settings) !== timing(this.settings) || sampleRate(settings) !== sampleRate(this.settings);
    // New signals do not start the scope over, so it still catches an event that comes with them.
    if (inputs !== this.inputs) this.primed = { below: false, above: false, opened: null };
    this.settings = settings;
    this.inputs = inputs;
    this.fresh = true;
    if (again && this.mode !== 'stop') this.arm();
  }

  /** A stopped scope gets no frames, so a command brings the time along. */
  press(command: Command, now = this.now): void {
    this.now = now;
    if (command === 'force') this.forced = this.mode !== 'stop';
    else if (command === 'middle') {
      const [low, high] = extremes(this.source(), this.now);
      this.middle = (low + high) / 2;
    } else if (command === 'scale') {
      this.scaled = autoScale(this.settings, this.inputs, this.now);
      if (Array.isArray(this.scaled)) return;
      this.keep();
      this.settings = this.scaled;
      this.enter('run');
    } else if (command === 'reset') {
      this.keep();
      this.shown = [];
      this.enter('run');
    } else if (command === 'restore') {
      if (!this.kept) return;
      this.shown = this.kept.shown;
      this.enter(this.kept.mode);
    } else if (command === 'clear') {
      this.shown = [];
      this.average = null;
      this.fresh = true;
    } else {
      // Single shows nothing until its event arrives.
      if (command === 'single') this.shown = [];
      if (command === 'stop') this.shown = this.shown.slice(-1);
      this.enter(command);
    }
  }

  private keep(): void {
    this.kept = { mode: this.mode, shown: this.shown };
  }

  private enter(mode: Mode): void {
    this.mode = mode;
    this.forced = false;
    this.fresh = true;
    this.average = null;
    if (mode !== 'stop') this.arm();
  }

  /** Move the clock forward and describe the screen. */
  frame(now: Instant): Frame {
    this.now = now;
    if (this.mode !== 'stop') this.acquire();
    const { settings } = this;
    const last = this.shown.at(-1);
    const math = last && settings.math.op !== 'Off' ? [last] : [];
    this.takeReadings(last);
    const tracesOf = (part: Settings) => [
      ...this.shown.flatMap((record) => part.channels.flatMap((channel, i) => (channel.on && record.inputs[i] ? view(record, i, part, channel) ?? [] : []))),
      // A spectrum has no time scale to zoom.
      ...(part !== settings && part.math.op === 'FFT' ? [] : math.flatMap((record) => mathView(record, part) ?? [])),
    ];
    const frame: Frame = {
      state: this.state(),
      mode: this.mode,
      rate: this.mode === 'stop' && last ? 1 / last.step : sampleRate(settings),
      traces: this.fresh ? tracesOf(settings) : null,
      zoom: this.fresh && settings.zoom.on ? tracesOf(detail(settings)) : null,
      sweeps: this.shown.length,
      readings: this.readings,
      mathless: math.some(({ inputs }) => !inputs[settings.math.a] || (settings.math.op !== 'FFT' && !inputs[settings.math.b])),
      ...(this.middle === undefined ? {} : { middle: this.middle }),
      ...(this.scaled === undefined ? {} : { scaled: this.scaled }),
    };
    this.fresh = false;
    this.middle = this.scaled = undefined;
    return frame;
  }

  private takeReadings(last: Record | undefined): void {
    this.unread ||= this.fresh;
    const due = !this.readAt || this.mode === 'stop' || between(this.readAt, this.now) >= READING_TIME || this.readings.length !== this.settings.measures.length;
    if (!this.unread || !due) return;
    this.readings = readings(last, detail(this.settings));
    // The zoomed part can hold too little, such as less than one period. The whole screen then answers.
    if (this.settings.zoom.on) {
      const whole = readings(last, this.settings);
      this.readings = this.readings.map((each, i) => (Number.isFinite(each.value) ? each : whole[i]!));
    }
    this.readAt = this.now;
    this.unread = false;
  }

  private source(): Signal {
    const { source, coupling } = this.settings.trigger;
    return source === 5 ? LINE : couple(this.inputs[source]!, coupling);
  }

  /** The record reaches equally far to both sides of the screen center. An average keeps only what the screen needs. */
  private span(): { from: number; count: number; step: number } {
    const { delay, memory, tdiv, acquire } = this.settings;
    const step = 1 / sampleRate(this.settings);
    const count = acquire.mode === 'Average' ? Math.min(memory, 2 * Math.ceil((DIVISIONS.across / 2) * tdiv / step + TAPS)) : memory;
    return { from: delay - (count / 2) * step, count, step };
  }

  /** Start to fill the memory. A trigger counts once the part before it is full. */
  private arm(): void {
    this.pending = null;
    this.startSearch(later(this.now, Math.max(0, -this.screenStart())));
  }

  private startSearch(from: Instant): void {
    this.cursor = this.waitingSince = from;
    this.primed = { below: false, above: false, opened: null };
  }

  /** The screen needs only its own part of the record, so do not wait for the rest. */
  private screenStart(): number {
    return this.settings.delay - (DIVISIONS.across / 2) * this.settings.tdiv;
  }

  private screenEnd(): number {
    return Math.max(0, this.settings.delay + (DIVISIONS.across / 2) * this.settings.tdiv);
  }

  private acquire(): void {
    const { settings } = this;
    const on = settings.channels.filter((_, i) => isAcquired(settings, i)).length;
    const read = DIVISIONS.across * settings.tdiv * sampleRate(settings) * Math.max(1, on);
    const most = this.mode === 'single' ? 1 : clamp(Math.floor(MOST_SAMPLES / read), 1, MOST_SWEEPS);
    const caught: Record[] = [];
    while (caught.length < most) {
      this.pending ??= this.search();
      if (!this.pending || between(later(this.pending.at, this.screenEnd()), this.now) < 0) break;
      const { at, triggered } = this.pending;
      caught.push(this.capture(at, triggered));
      this.pending = null;
      if (triggered) this.lastEdge = this.now;
      if (this.mode === 'single') { this.mode = 'stop'; break; }
      this.rearm(at);
      if (!triggered) break;
    }
    // Each average already holds the sweeps before it.
    if (caught.length) { this.shown = settings.acquire.mode === 'Average' ? caught.slice(-1) : caught; this.fresh = true; }
  }

  private search(): { at: Instant; triggered: boolean } | null {
    const { trigger, channels, tdiv } = this.settings;
    if (this.forced) {
      this.forced = false;
      return { at: this.now, triggered: false };
    }
    const span = between(this.cursor, this.now);
    if (span <= 0) return null;
    const signal = this.source();
    const limits = {
      level: trigger.source === 5 ? 0 : trigger.level,
      hysteresis: trigger.source < 4 ? HYSTERESIS.divisions * channels[trigger.source]!.scale : HYSTERESIS.ext,
    };
    const find = (from: Instant, primed?: Primed) => {
      const span = between(from, this.now);
      const found = trigger.type === 'Edge'
        ? findEdge(signal, from, span, { ...limits, slope: trigger.slope }, LOOKS, primed)
        : findPulse(signal, from, span, { ...limits, polarity: trigger.polarity, when: trigger.when, width: trigger.width }, LOOKS, primed);
      return found === null ? null : { at: later(from, found), triggered: true };
    };
    let found = find(this.cursor, this.primed);
    if (!found) {
      // A single event must not fall into the time that the search skips.
      const event = eventIn(signal, this.cursor, this.now);
      if (event) found = find(later(event, -1e-9));
    }
    if (found) return found;
    this.cursor = this.now;
    const patience = Math.max(PATIENCE, DIVISIONS.across * tdiv);
    if (this.mode === 'run' && trigger.mode === 'Auto' && between(this.waitingSince, this.now) > patience) {
      // A random moment, since nothing ties the sweep to the signal.
      return { at: later(this.now, -1e-3 * this.random()), triggered: false };
    }
    return null;
  }

  private capture(trigger: Instant, triggered: boolean): Record {
    const { settings } = this;
    const { from, count, step } = this.span();
    const averages = settings.acquire.mode === 'Average';
    const thinned = isThinned(settings);
    this.count++;
    const record: Record = {
      // The sample clock runs on its own, so the trigger falls anywhere between two samples.
      // An average puts each sample in the nearest place. An alias then differs from sweep to sweep and averages away.
      trigger: averages && thinned ? later(trigger, -this.random() * step) : trigger,
      triggered,
      first: from + (averages ? 0 : this.random() * step),
      step,
      count,
      seed: this.count,
      // At the full rate the samples already hold everything.
      peaks: settings.acquire.mode === 'Peak detect' && thinned,
      means: null,
      inputs: settings.channels.map(({ scale, pos, invert }, i) => (isAcquired(settings, i) ? { signal: this.inputs[i]!, scale, pos, invert } : null)),
    };
    return averages ? this.addToAverage(record) : record;
  }

  private addToAverage(record: Record): Record {
    const { first, step, count, inputs } = record;
    const key = JSON.stringify([first, step, count, inputs.map((input) => input && [input.scale, input.pos, input.invert])]);
    if (this.average?.key !== key || this.average.inputs !== this.inputs) {
      this.average = { key, inputs: this.inputs, sweeps: 0, means: inputs.map((input) => input && new Float64Array(count)) };
    }
    const { average } = this;
    average.sweeps = Math.min(average.sweeps + 1, this.settings.acquire.count);
    average.means.forEach((mean, i) => {
      if (!mean) return;
      const samples = readSamples(record, i, 0, count);
      for (let k = 0; k < count; k++) mean[k]! += (samples[k]! - mean[k]!) / average.sweeps;
    });
    return { ...record, means: average.means };
  }

  /** Get ready for the next trigger, then skip most of the time that is left before now. */
  private rearm(edge: Instant): void {
    const ready = this.screenEnd() + BUSY * (1 + this.random()) + Math.max(0, -this.screenStart());
    const next = later(edge, Math.max(ready, this.settings.trigger.holdoff));
    const spare = (between(next, this.now) - this.screenEnd()) / 2;
    const signal = this.source();
    let skip = 0;
    if (spare > 0 && !eventIn(signal, next, this.now)) {
      // Whole cycles keep the place in the pattern, so holdoff works as if no sweep was skipped.
      const period = periodOf(signal);
      skip = period ? Math.floor(spare / period) * period : spare;
    }
    this.startSearch(later(next, skip));
  }

  private state(): State {
    if (this.mode === 'stop') return 'Stop';
    if (this.mode === 'single') return 'Wait';
    const { tdiv, trigger } = this.settings;
    const recent = this.lastEdge && between(this.lastEdge, this.now) < Math.max(0.3, 2.5 * DIVISIONS.across * tdiv) + trigger.holdoff;
    if (recent && this.shown.at(-1)?.triggered !== false) return 'Triggered';
    return trigger.mode === 'Auto' ? 'Auto' : 'Wait';
  }

  /** Repeatable random numbers from 0 to 1. */
  private draws = 1;
  private random(): number {
    this.draws = (Math.imul(this.draws, 1664525) + 1013904223) >>> 0;
    return this.draws / 2 ** 32;
  }
}
