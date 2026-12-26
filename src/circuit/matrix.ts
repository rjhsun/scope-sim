import { add, divide, magnitude, multiply, real, scale, squareRoot, subtract } from './complex';
import type { Complex } from './complex';

/** Small dense matrices, stored as rows. */
export type Matrix = Complex[][];
export type Vector = Complex[];

export const dot = (a: Vector, b: Vector): Complex => a.reduce((total, value, i) => add(total, multiply(value, b[i]!)), real(0));
export const times = (a: Matrix, x: Vector): Vector => a.map((row) => dot(row, x));
export const transpose = (a: Matrix): Matrix => a.map((_, i) => a.map((row) => row[i]!));

/** Factor a matrix once, then solve for any right side. */
export function factor(a: Matrix): (b: Vector) => Vector {
  const n = a.length;
  // Rows mix volts and amps, so compare pivots after scaling each row to 1.
  const weight = a.map((row) => 1 / (Math.max(...row.map(magnitude)) || 1));
  const lu = a.map((row, i) => row.map((value) => scale(value, weight[i]!)));
  const order = lu.map((_, i) => i);
  for (let k = 0; k < n; k++) {
    let best = k;
    for (let i = k + 1; i < n; i++) if (magnitude(lu[i]![k]!) > magnitude(lu[best]![k]!)) best = i;
    [lu[k], lu[best]] = [lu[best]!, lu[k]!];
    [order[k], order[best]] = [order[best]!, order[k]!];
    // Inverse iteration factors a matrix that is singular on purpose.
    if (magnitude(lu[k]![k]!) < 1e-300) lu[k]![k] = real(1e-20);
    for (let i = k + 1; i < n; i++) {
      const ratio = divide(lu[i]![k]!, lu[k]![k]!);
      lu[i]![k] = ratio;
      if (ratio.re === 0 && ratio.im === 0) continue;
      for (let j = k + 1; j < n; j++) lu[i]![j] = subtract(lu[i]![j]!, multiply(ratio, lu[k]![j]!));
    }
  }
  return (b) => {
    const x = order.map((from) => scale(b[from]!, weight[from]!));
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) x[i] = subtract(x[i]!, multiply(lu[i]![j]!, x[j]!));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) x[i] = subtract(x[i]!, multiply(lu[i]![j]!, x[j]!));
      x[i] = divide(x[i]!, lu[i]![i]!);
    }
    return x;
  };
}

/**
 * Scale rows and columns by powers of 2 until they match in size.
 * Returns the scaled matrix and the factors d, where scaled[i][j] = a[i][j] · d[j] / d[i].
 */
export function balance(a: number[][]): { matrix: number[][]; d: number[] } {
  const matrix = a.map((row) => [...row]);
  const n = matrix.length;
  const d = matrix.map(() => 1);
  for (let pass = 0, busy = true; busy && pass < 100; pass++) {
    busy = false;
    for (let i = 0; i < n; i++) {
      let row = 0;
      let column = 0;
      for (let j = 0; j < n; j++) if (j !== i) { row += Math.abs(matrix[i]![j]!); column += Math.abs(matrix[j]![i]!); }
      if (row === 0 || column === 0) continue;
      const f = 2 ** Math.round(Math.log2(row / column) / 2);
      if (column * f + row / f >= 0.95 * (column + row)) continue;
      busy = true;
      d[i]! *= f;
      for (let j = 0; j < n; j++) { matrix[i]![j]! /= f; }
      for (let j = 0; j < n; j++) { matrix[j]![i]! *= f; }
    }
  }
  return { matrix, d };
}

/** All eigenvalues, by reduction to Hessenberg form and shifted QR steps. */
export function eigenvalues(a: number[][]): Complex[] {
  const n = a.length;
  const h = a.map((row) => [...row]);
  for (let k = 1; k < n - 1; k++) {
    let best = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(h[i]![k - 1]!) > Math.abs(h[best]![k - 1]!)) best = i;
    if (h[best]![k - 1] === 0) continue;
    [h[k], h[best]] = [h[best]!, h[k]!];
    for (const row of h) [row[k], row[best]] = [row[best]!, row[k]!];
    for (let i = k + 1; i < n; i++) {
      const ratio = h[i]![k - 1]! / h[k]![k - 1]!;
      if (ratio === 0) continue;
      for (let j = k - 1; j < n; j++) h[i]![j]! -= ratio * h[k]![j]!;
      for (const row of h) row[k]! += ratio * row[i]!;
    }
  }

  const m: Matrix = h.map((row, i) => row.map((value, j) => real(j < i - 1 ? 0 : value)));
  const size = Math.max(...m.flat().map(magnitude)) || 1;
  const found: Complex[] = [];
  for (let end = n - 1, tries = 0; end >= 0;) {
    let start = end;
    while (start > 0) {
      const near = magnitude(m[start]![start]!) + magnitude(m[start - 1]![start - 1]!);
      if (magnitude(m[start]![start - 1]!) <= Number.EPSILON * near + Number.EPSILON ** 2 * size) break;
      start--;
    }
    if (start === end) {
      found.push(m[end]![end]!);
      end--;
      tries = 0;
      continue;
    }
    if (++tries > 200) throw new Error('The eigenvalues did not converge.');

    // Shift by the eigenvalue of the last 2 by 2 block that is closer to its corner.
    const [p, q, r, s] = [m[end - 1]![end - 1]!, m[end - 1]![end]!, m[end]![end - 1]!, m[end]![end]!];
    const half = scale(subtract(p, s), 0.5);
    const root = squareRoot(add(multiply(half, half), multiply(q, r)));
    const far = magnitude(add(half, root)) >= magnitude(subtract(half, root)) ? add(half, root) : subtract(half, root);
    let shift = magnitude(far) === 0 ? s : subtract(s, divide(multiply(q, r), far));
    // An odd shift now and then breaks a cycle.
    if (tries % 12 === 0) shift = add(s, real(magnitude(r)));

    for (let i = start; i <= end; i++) m[i]![i] = subtract(m[i]![i]!, shift);
    const turns: { c: number; s: Complex }[] = [];
    for (let k = start; k < end; k++) {
      const [x, y] = [m[k]![k]!, m[k + 1]![k]!];
      const length = Math.hypot(x.re, x.im, y.re, y.im);
      const ax = magnitude(x);
      // A unitary turn that clears the entry under the diagonal.
      const c = length === 0 ? 1 : ax / length;
      const unit = ax === 0 ? real(1) : scale(x, 1 / ax);
      const turn = length === 0 ? real(0) : scale(multiply(unit, { re: y.re, im: -y.im }), 1 / length);
      turns.push({ c, s: turn });
      for (let j = k; j <= end; j++) {
        const [u, v] = [m[k]![j]!, m[k + 1]![j]!];
        m[k]![j] = add(scale(u, c), multiply(turn, v));
        m[k + 1]![j] = subtract(scale(v, c), multiply({ re: turn.re, im: -turn.im }, u));
      }
    }
    turns.forEach(({ c, s: turn }, offset) => {
      const k = start + offset;
      for (let i = start; i <= Math.min(k + 1, end); i++) {
        const [u, v] = [m[i]![k]!, m[i]![k + 1]!];
        m[i]![k] = add(scale(u, c), multiply({ re: turn.re, im: -turn.im }, v));
        m[i]![k + 1] = subtract(scale(v, c), multiply(turn, u));
      }
    });
    for (let i = start; i <= end; i++) m[i]![i] = add(m[i]![i]!, shift);
  }
  return found;
}
