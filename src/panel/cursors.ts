import { clamp } from '../number';
import { DIVISIONS } from '../scope/settings';
import { spanOf } from '../scope/spectrum';
import type { Settings } from '../scope/settings';

/** How one pair of cursors moves and reads. */
export interface Axis {
  unit: string;
  /** The value that the learner reads, for one unit of the stored value. */
  factor: number;
  step: number;
  /** Where the pair starts. */
  start: [first: number, second: number];
  range: [low: number, high: number];
  /** Place on the screen, in divisions right of or above the center. */
  place: (value: number) => number;
}

/** Whether the cursors measure frequency and decibels. */
export const inHertz = ({ cursors, math }: Settings): boolean => cursors.source === 4 && math.op === 'FFT';
/** Unit of the math trace. */
export const mathUnit = ({ math }: Settings): string => (math.op === 'A × B' ? 'V²' : 'V');

/** Both pairs of cursors on their source. rate is the sample rate on the screen. */
export function cursorAxes(settings: Settings, rate: number): { x: Axis; y: Axis } {
  const { cursors, channels, math, tdiv, delay } = settings;
  if (inHertz(settings)) {
    const { low, high, span, center } = spanOf(math, rate);
    const { db, top } = math;
    return {
      x: { unit: 'Hz', factor: 1, step: span / 500, start: [low + span / 4, low + (3 * span) / 4], range: [low, high], place: (freq) => ((freq - center) / span) * DIVISIONS.across },
      y: { unit: 'dBV', factor: 1, step: db / 10, start: [top - 6 * db, top - 2 * db], range: [top - 8 * db, top], place: (level) => 4 + (level - top) / db },
    };
  }
  const { scale, pos, ratio } = channels[cursors.source] ?? { ...math, ratio: 1 };
  const [half, tall] = [DIVISIONS.across / 2, DIVISIONS.down / 2];
  return {
    x: { unit: 's', factor: 1, step: tdiv / 50, start: [delay - (half / 2) * tdiv, delay + (half / 2) * tdiv], range: [delay - half * tdiv, delay + half * tdiv], place: (t) => (t - delay) / tdiv },
    y: { unit: cursors.source === 4 ? mathUnit(settings) : 'V', factor: ratio, step: scale / 50, start: [(-2 - pos) * scale, (2 - pos) * scale], range: [(-tall - pos) * scale, (tall - pos) * scale], place: (v) => v / scale + pos },
  };
}

/** Put the voltage cursors, or both pairs, at their starting places. */
export function placeCursors(settings: Settings, rate: number, both: boolean): void {
  const { x, y } = cursorAxes(settings, rate);
  settings.cursors.y = y.start;
  if (both) settings.cursors.x = x.start;
}

/** A cursor that is off the screen comes back to the nearest edge when it is chosen. */
export function fetchCursor(settings: Settings, rate: number, axis: 'x' | 'y', i: 0 | 1): void {
  const { cursors } = settings;
  if (!cursors.on) return;
  const [low, high] = cursorAxes(settings, rate)[axis].range;
  const inset = (high - low) * 0.02;
  if (cursors[axis][i] < low || cursors[axis][i] > high) cursors[axis][i] = clamp(cursors[axis][i], low + inset, high - inset);
}

/** Second minus first, as the learner reads it. */
export const difference = (settings: Settings, rate: number, axis: 'x' | 'y'): number => {
  const [first, second] = settings.cursors[axis];
  return (second - first) * cursorAxes(settings, rate)[axis].factor;
};
