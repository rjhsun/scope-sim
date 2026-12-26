/**
 * A moment on the simulation clock. Whole seconds stay apart from the fraction,
 * so a scope that has run for hours still resolves far less than a picosecond.
 */
export interface Instant {
  whole: number;
  part: number;
}

export function instant(seconds: number, extra = 0): Instant {
  const whole = Math.floor(seconds) + Math.floor(extra);
  const part = seconds - Math.floor(seconds) + (extra - Math.floor(extra));
  return part >= 1 ? { whole: whole + 1, part: part - 1 } : { whole, part };
}

export function later(from: Instant, seconds: number): Instant {
  const { whole, part } = instant(from.part, seconds);
  return { whole: from.whole + whole, part };
}

/** Seconds from one moment to another. */
export const between = (from: Instant, to: Instant): number => (to.whole - from.whole) + (to.part - from.part);

/** Time since the last start of a cycle, from 0 up to the period. The remainder operator is exact. */
export function phaseIn(time: Instant, period: number): number {
  return wrap((time.whole % period) + (time.part % period), period);
}

export function wrap(time: number, period: number): number {
  // Most calls need no division, and a remainder is slow.
  if (time >= 0 && time < period) return time;
  const rest = time % period;
  if (rest >= 0) return rest;
  // A tiny negative rest can round up to a full period.
  return rest + period < period ? rest + period : 0;
}
