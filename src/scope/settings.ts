import type { FrontEnd } from '../circuit/probe';

export interface Channel extends FrontEnd {
  on: boolean;
  /** Volts per division at the input. The probe ratio only changes labels and readings. */
  scale: number;
  /** Place of 0 V on the screen, in divisions above the center. */
  pos: number;
  ratio: 1 | 10;
}

export interface Trigger {
  /** 0 to 3 for the channels, 4 for EXT, 5 for the mains line. */
  source: number;
  slope: 'Rising' | 'Falling' | 'Either';
  /** Volts at the input. */
  level: number;
  mode: 'Auto' | 'Normal';
  holdoff: number;
}

export interface Settings {
  channels: Channel[];
  /** Seconds per division. */
  tdiv: number;
  /** Time from the trigger to the center of the screen. */
  delay: number;
  trigger: Trigger;
  /** Points in a record. */
  memory: number;
}

export const DIVISIONS = { across: 10, down: 8 };
export const LIMITS = { tdiv: [5e-9, 0.1], scale: [2e-3, 5], pos: 8, level: 6 } as const;
const FASTEST_RATE = 1e9;

export const defaults = (): Settings => ({
  channels: [0, 1, 2, 3].map((i) => ({ on: i === 0, scale: 1, pos: 0, ratio: 1, coupling: 'DC', limit: false })),
  tdiv: 1e-4,
  delay: 0,
  trigger: { source: 0, slope: 'Rising', level: 0, mode: 'Auto', holdoff: 6e-8 },
  memory: 1e5,
});

/** Channels share the converters, and the memory has to cover the screen. */
export function sampleRate({ channels, memory, tdiv }: Settings): number {
  const on = channels.filter((channel) => channel.on).length;
  return Math.min(FASTEST_RATE / (on > 2 ? 4 : on > 1 ? 2 : 1), memory / (DIVISIONS.across * tdiv));
}
