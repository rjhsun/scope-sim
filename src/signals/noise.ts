/** Mix the bits of a seed and an index into a number from 0 up to 1. */
function uniform(seed: number, index: number): number {
  // The high part keeps indexes beyond 32 bits apart.
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index >>> 0, 0xc2b2ae35) ^ Math.imul(Math.floor(index / 2 ** 32), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/**
 * Random noise with a bell curve and a standard deviation of 1.
 * The same seed and index always give the same value, so any sample can be read again.
 */
export function noise(seed: number, index: number): number {
  const radius = Math.sqrt(-2 * Math.log(1 - uniform(seed, 2 * index)));
  return radius * Math.cos(2 * Math.PI * uniform(seed, 2 * index + 1));
}
