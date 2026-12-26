export const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x));

const PREFIXES: [size: number, letter: string][] = [
  [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
];

const PREFIX_NAMES: Record<string, string> = { G: 'giga', M: 'mega', k: 'kilo', m: 'milli', µ: 'micro', n: 'nano', p: 'pico' };
/** The prefix that a readout of this value carries, or null when it needs none. */
export function prefixOf(value: number): { letter: string; name: string } | null {
  const letter = PREFIXES.find(([size]) => Math.abs(value) >= size * 0.9995)?.[1] ?? 'p';
  return letter ? { letter, name: PREFIX_NAMES[letter]! } : null;
}

/** A number with an SI prefix, as in 1.50 kHz. */
export function si(value: number, unit: string, digits = 3): string {
  if (!Number.isFinite(value)) return '---';
  const rounded = Number(value.toPrecision(digits));
  if (Math.abs(rounded) < 1e-12) return `0 ${unit}`;
  const [size, letter] = PREFIXES.find(([s]) => Math.abs(rounded) >= s * 0.999999) ?? PREFIXES.at(-1)!;
  const scaled = Math.abs(rounded / size);
  const places = Math.max(0, digits - 1 - Math.floor(Math.log10(scaled) + 1e-9));
  return `${rounded < 0 ? '−' : ''}${scaled.toFixed(places)} ${letter}${unit}`;
}

/** A readout. Decibels, percent and degrees take no SI prefix. */
export function reading(value: number, unit: string): string {
  if (!Number.isFinite(value)) return '---';
  if (!/^(dB|%|°)/.test(unit)) return si(value, unit);
  return `${value.toFixed(1).replace('-', '−')}${unit === '°' ? '' : ' '}${unit}`;
}

/** Next value in the 1, 2, 5 sequence. */
export function step125(value: number, direction: number): number {
  const decade = Math.floor(Math.log10(value) + 1e-9);
  const list = [-1, 0, 1].flatMap((d) => [1, 2, 5].map((m) => Number(`${m}e${decade + d}`)));
  return direction > 0 ? list.find((v) => v > value * 1.0001)! : list.findLast((v) => v < value * 0.9999)!;
}
