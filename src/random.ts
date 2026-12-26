/** Random numbers from 0 up to 1. */
export type Random = () => number;

/** Spread evenly over decades and keep three digits. */
export const spread = (random: Random, low: number, high: number): number => Number((low * (high / low) ** random()).toPrecision(3));
export const pick = <T>(random: Random, options: readonly T[]): T => options[Math.floor(random() * options.length)]!;
/** A whole number from low to high. */
export const whole = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
