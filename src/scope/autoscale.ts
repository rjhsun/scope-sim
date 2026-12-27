import type { Signal } from '../circuit/signal';
import { clamp, step125 } from '../number';
import { later } from '../signals/time';
import type { Instant } from '../signals/time';
import { LIMITS, SHORTEST_HOLDOFF, levelStep, sampleRate, settle } from './settings';
import type { Settings } from './settings';
import { widenSpan } from './spectrum';
import { extremes, findEdge } from './trigger';

/** Peak to peak volts at the input that count as a signal. The hum on an open tip stays below it. */
const SMALLEST = 0.01;
/** Less than this is no signal at all. */
const LEAST = 1e-3;
/** Why Auto Scale changed nothing. A steady signal has a level, but too little movement. */
export type NoSignal = 'none' | 'steady' | 'small';
/** Divisions that a trace may fill, for one to four signals. */
const ROOM = [5.5, 3.4, 2.3, 1.7];
const EDGES = 16;
/** How long to wait for an edge, in seconds. */
const LONGEST = 2.5;

/**
 * Find the channels that carry a signal and settings that show them, or the reason for each channel when none does.
 * Coupling, bandwidth limit, invert and probe ratio stay as they are.
 */
export function autoScale(settings: Settings, inputs: readonly Signal[], now: Instant): Settings | NoSignal[] {
  const all = settings.channels.map((_, i) => {
    const [low, high] = extremes(inputs[i]!, now);
    return { i, height: high - low, middle: (low + high) / 2 };
  });
  const found = all.filter(({ height }) => height > SMALLEST);
  const [first] = found;
  if (!first) return all.map(({ height, middle }) => (Math.abs(middle) > SMALLEST ? 'steady' : height > LEAST ? 'small' : 'none'));

  const scaled = structuredClone(settings);
  for (const channel of scaled.channels) channel.on = false;
  found.forEach(({ i, height, middle }, order) => {
    const slot = 4 - (8 / found.length) * (order + 0.5);
    // The most sensitive scale that fits the trace and keeps 0 V on the screen.
    let scale: number = LIMITS.scale[0];
    while (scale < LIMITS.scale[1] && (height / scale > ROOM[found.length - 1]! || Math.abs(slot - middle / scale) > 4)) scale = step125(scale, 1);
    const pos = Math.round((slot - middle / scale) * 20) / 20;
    Object.assign(scaled.channels[i]!, { on: true, scale, pos });
  });

  const period = typicalPeriod(inputs[first.i]!, now, first.middle, first.height * 0.15);
  if (period) scaled.tdiv = clamp(step125(period * 0.2, 1), ...LIMITS.tdiv);
  scaled.delay = 0;
  scaled.zoom.on = false;
  widenSpan(scaled.math, sampleRate(scaled), scaled.tdiv);
  Object.assign(scaled.trigger, { type: 'Edge', source: first.i, slope: 'Rising', mode: 'Auto', coupling: 'DC', holdoff: SHORTEST_HOLDOFF });
  scaled.trigger.level = settle(first.middle, levelStep(scaled));
  return scaled;
}

/** The middle one of several times between rising edges. */
function typicalPeriod(signal: Signal, now: Instant, level: number, hysteresis: number): number | null {
  const gaps: number[] = [];
  let from = now;
  for (let i = 0; i <= EDGES; i++) {
    const gap = findEdge(signal, from, LONGEST, { slope: 'Rising', level, hysteresis }, 20000);
    if (gap === null) break;
    // The first search starts anywhere in a cycle.
    if (i) gaps.push(gap);
    from = later(from, gap);
  }
  return gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? null;
}
