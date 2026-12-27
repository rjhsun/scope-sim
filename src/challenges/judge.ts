import type { Bench } from '../bench/bench';
import { inputsFor } from '../bench/inputs';
import type { Front } from '../bench/inputs';
import { prefixOf, reading } from '../number';
import { extremes } from '../scope/trigger';
import { instant } from '../signals/time';

/** One thing to find. */
export interface Field {
  label: string;
  unit: 'V' | 'Hz' | 's' | '°' | 'dB' | '';
  truth: number | string;
  /** Largest error that still counts as correct. */
  room: number;
  example: string;
  /** What to do about an answer that is wrong for no known reason. */
  advice: string;
  /** Choices for a field without a number. */
  options?: readonly string[];
  /** The point where a probe sees this peak to peak voltage. */
  peaksAt?: string;
  /** Points whose probes must be compensated for this reading. */
  trimmed?: readonly string[];
  /** The point whose edges a 1x probe slows down. */
  fastAt?: string;
  /** Whether a holdoff makes the trace stand still, for a task that asks for it. */
  stands?: (holdoff: number) => boolean;
  /** Marks a voltage that AC coupling removes. */
  steady?: true;
}
export interface Verdict {
  good: boolean;
  text: string;
  /** The field that needs another look. */
  field?: number;
}
/** What the learner used. Recognizable errors come from here. */
export interface Context {
  bench: Bench;
  fronts: readonly Front[];
  /** Sample rate on the screen. */
  rate: number;
  holdoff: number;
}

const SCALES: Record<string, number> = { G: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, u: 1e-6, µ: 1e-6, μ: 1e-6, n: 1e-9, p: 1e-12 };

/** Read a number with an SI prefix, such as 1.5k or 20 mV. */
export function parseSi(text: string): number {
  const match = /^\s*([-+−]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*([GMkKmuµμnp]?)\s*(?:[Hh][Zz]|[Vv](?:pp|PP|p-p)?|[Ss]|dB[Vv]?|db|deg|°)?\s*$/.exec(text.replace(',', '.'));
  if (!match) return NaN;
  return Number(match[1]!.replace('−', '-')) * (SCALES[match[2]!] ?? 1);
}

export const show = ({ truth, unit }: Field): string => (typeof truth === 'string' ? truth : reading(truth, unit));

/** A sine far above the sample rate shows up at this frequency. */
export const aliasOf = (freq: number, rate: number): number => Math.abs(freq - Math.round(freq / rate) * rate);

/** How far a trimmer may be off and still look flat. */
export const FLAT = 0.03;

const near = (value: number, goal: number, room: number) => Math.abs(value - goal) <= room;
/** Factors of a missing or wrong prefix. */
const PREFIX_SLIPS = [1e3, 1e6, 1e9, 1e12].flatMap((factor) => [factor, 1 / factor]);
const probeName = (i: number) => (i < 4 ? `probe ${i + 1}` : 'the EXT probe');
const upper = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** Explain an answer that is off for a reason that the bench or the numbers give away. */
function explain(field: Field, value: number, { bench, fronts, rate }: Context): string {
  const { truth, room, unit, label, advice, peaksAt, trimmed, fastAt, steady } = field;
  const name = label.toLowerCase();
  if (typeof truth === 'string') return advice;
  const share = room / Math.abs(truth);
  const off = (factor: number) => truth !== 0 && near(value / (truth * factor), 1, share);
  if (unit === 'V') {
    if (off(10) || off(0.1)) return `${label} is off by 10. Match the Probe softkey to the switch on the probe.`;
    if (steady && near(value, 0, room / 2)) return 'AC coupling removes the offset. Use DC coupling and read the mean.';
    if (peaksAt) {
      if (off(0.5)) return `This is half the ${name} value. Measure from the lowest point to the highest.`;
      const signals = inputsFor(bench, fronts);
      for (const [i, { tip, ten, trim }] of bench.probes.entries()) {
        if (tip !== peaksAt || !ten || Math.abs(trim) <= FLAT) continue;
        const [low, high] = extremes(signals[i]!, instant(0));
        if (near(value, (high - low) * 10, room)) return `That matches the screen, but ${probeName(i)} needs compensation. Connect it to the square wave of the scope and turn its screw first.`;
      }
    }
  }
  if (unit === 'Hz') {
    const alias = aliasOf(truth, rate);
    if (alias < truth && near(value, alias, 0.05 * alias)) return `That is an alias at ${reading(rate, 'Sa/s')}. Let the scope run, and turn to a faster time scale until the frequency stops changing.`;
    if (near(value * truth, 1, share)) return 'That is the period. Divide 1 by it.';
  }
  if (unit === 'V' || unit === 'Hz' || unit === 's') {
    if (PREFIX_SLIPS.some(off)) {
      const prefix = prefixOf(truth);
      return `Check the prefix of ${name}.${prefix ? ` Type ${prefix.letter === 'µ' ? 'u' : prefix.letter} for ${prefix.name}.` : ''}`;
    }
    if (unit === 'Hz' && PREFIX_SLIPS.some((slip) => near(value * truth * slip, 1, share))) return 'That is the period. Divide 1 by it and check the prefix.';
  }
  const slow = fastAt ? bench.probes.findIndex(({ tip, ten }) => tip === fastAt && !ten) : -1;
  if (slow >= 0) return `${upper(probeName(slow))} is at 1x, which passes only 6 MHz. Set its switch to 10x.`;
  const bent = trimmed ? bench.probes.findIndex(({ tip, ten, trim }) => tip !== null && trimmed.includes(tip) && ten && Math.abs(trim) > FLAT) : -1;
  if (bent >= 0) return `${upper(probeName(bent))} needs compensation. Connect it to the square wave of the scope and turn its screw first.`;
  return advice;
}

/** Check the answers in order, and explain the first one that is wrong. */
export function judge(fields: readonly Field[], answers: readonly string[], context: Context): Verdict {
  for (const [i, field] of fields.entries()) {
    const text = answers[i]?.trim() ?? '';
    const { label, truth, unit, room, example } = field;
    if (!text) return { good: false, text: `Fill in ${label.toLowerCase()}.`, field: i };
    if (typeof truth === 'string') {
      if (text !== truth) return { good: false, text: field.advice, field: i };
      continue;
    }
    const entered = parseSi(text);
    if (Number.isNaN(entered)) return { good: false, text: `Enter ${label.toLowerCase()} as a number, such as ${example}.`, field: i };
    // The sign of these depends only on the order of the two readings.
    const value = unit === '°' || unit === 'dB' ? Math.abs(entered) : entered;
    if (!near(value, truth, room)) return { good: false, text: explain(field, value, context), field: i };
    if (field.stands && !field.stands(context.holdoff)) return { good: false, text: `${label} is right. Now set a holdoff that makes the trace stand still.` };
  }
  return { good: true, text: 'Correct.' };
}
