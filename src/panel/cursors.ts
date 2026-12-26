import { clamp } from '../number';
import { DIVISIONS } from '../scope/settings';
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

/** Unit of the math trace. */
export const mathUnit = ({ math }: Settings): string => (math.op === 'A × B' ? 'V²' : 'V');

export function cursorAxes(settings: Settings): { x: Axis; y: Axis } {
  const { cursors, channels, math, tdiv, delay } = settings;
  const { scale, pos, ratio } = channels[cursors.source] ?? { ...math, ratio: 1 };
  const [half, tall] = [DIVISIONS.across / 2, DIVISIONS.down / 2];
  return {
    x: { unit: 's', factor: 1, step: tdiv / 50, start: [delay - (half / 2) * tdiv, delay + (half / 2) * tdiv], range: [delay - half * tdiv, delay + half * tdiv], place: (t) => (t - delay) / tdiv },
    y: { unit: cursors.source === 4 ? mathUnit(settings) : 'V', factor: ratio, step: scale / 50, start: [(-2 - pos) * scale, (2 - pos) * scale], range: [(-tall - pos) * scale, (tall - pos) * scale], place: (v) => v / scale + pos },
  };
}

/** Put the voltage cursors, or both pairs, at their starting places. */
export function placeCursors(settings: Settings, both: boolean): void {
  const { x, y } = cursorAxes(settings);
  settings.cursors.y = y.start;
  if (both) settings.cursors.x = x.start;
}

/** A cursor that is off the screen comes back to the nearest edge when it is chosen. */
export function fetchCursor(settings: Settings, axis: 'x' | 'y', i: 0 | 1): void {
  const { cursors } = settings;
  if (!cursors.on) return;
  const [low, high] = cursorAxes(settings)[axis].range;
  const inset = (high - low) * 0.02;
  if (cursors[axis][i] < low || cursors[axis][i] > high) cursors[axis][i] = clamp(cursors[axis][i], low + inset, high - inset);
}

/** Second minus first, as the learner reads it. */
export const difference = (settings: Settings, axis: 'x' | 'y'): number => {
  const [first, second] = settings.cursors[axis];
  return (second - first) * cursorAxes(settings)[axis].factor;
};
