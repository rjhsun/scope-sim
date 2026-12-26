export interface Complex {
  re: number;
  im: number;
}

export const tau = 2 * Math.PI;

export const real = (re: number): Complex => ({ re, im: 0 });
export const magnitude = (z: Complex): number => Math.hypot(z.re, z.im);
export const add = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const subtract = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const scale = (z: Complex, gain: number): Complex => ({ re: gain * z.re, im: gain * z.im });
export const multiply = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });

export function divide(a: Complex, b: Complex): Complex {
  const size = b.re ** 2 + b.im ** 2;
  return { re: (a.re * b.re + a.im * b.im) / size, im: (a.im * b.re - a.re * b.im) / size };
}

export function exp(z: Complex): Complex {
  const size = Math.exp(z.re);
  return { re: size * Math.cos(z.im), im: size * Math.sin(z.im) };
}

export function squareRoot(z: Complex): Complex {
  const size = Math.sqrt((magnitude(z) + Math.abs(z.re)) / 2);
  if (size === 0) return real(0);
  const other = Math.abs(z.im) / (2 * size);
  const sign = z.im < 0 ? -1 : 1;
  return z.re >= 0 ? { re: size, im: sign * other } : { re: other, im: sign * size };
}

/** exp(z) − 1 without losing digits near zero. */
export function expMinusOne({ re, im }: Complex): Complex {
  const half = Math.sin(im / 2);
  return { re: Math.expm1(re) * Math.cos(im) - 2 * half * half, im: Math.exp(re) * Math.sin(im) };
}
