import type { Generator } from './generator';

/** Values that a challenge hides in the boards. A board without them keeps its usual parts. */
export interface Unknowns {
  /** Waveform at point A. */
  wave?: Generator;
  /** Series resistance of the output capacitor of the converter, in ohms. It sets the ripple. */
  resistance?: number;
  /** Rise time of PWM, in seconds. */
  rise?: number;
  /** Capacitor of the filter, in farads. */
  capacitor?: number;
  burst?: { pattern: string; bitTime: number };
  /** How much longer than usual the push button bounces. */
  bounce?: number;
  /** Width of the rare glitch, in seconds. */
  glitch?: number;
  /** The two tones at point B. The small one is a number of decibels below the large one. */
  tones?: { large: number; small: number; below: number };
  /** Frequency of a sine at point C. */
  fast?: number;
}
