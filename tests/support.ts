import type { Network } from '../src/circuit/network';
import { sample, through } from '../src/circuit/signal';
import { instant } from '../src/signals/time';
import type { Wave } from '../src/signals/wave';

/** Repeatable random numbers from 0 to 1. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Invert a real matrix by elimination with row pivots. */
function invert(a: number[][]): number[][] {
  const n = a.length;
  const m = a.map((row, i) => {
    const size = Math.max(...row.map(Math.abs));
    return [...row, ...row.map((_, j) => (i === j ? 1 : 0))].map((v) => v / size);
  });
  for (let k = 0; k < n; k++) {
    let best = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(m[i]![k]!) > Math.abs(m[best]![k]!)) best = i;
    [m[k], m[best]] = [m[best]!, m[k]!];
    const pivot = m[k]![k]!;
    m[k] = m[k]!.map((v) => v / pivot);
    for (let i = 0; i < n; i++) {
      const ratio = m[i]![k]!;
      if (i !== k && ratio !== 0) m[i] = m[i]!.map((v, j) => v - ratio * m[k]![j]!);
    }
  }
  return m.map((row) => row.slice(n));
}

/**
 * Step the circuit equations through time from rest with the trapezoid rule.
 * This shares only the list of parts with the solver under test. The input must start at zero.
 */
export function integrate(net: Network, waves: Record<string, Wave>, node: string, step: number, count: number): Float64Array {
  const { G, C, column, index } = net.equations();
  const inputs = Object.entries(waves).map(([name, wave]) => ({
    b: column(name),
    u: sample(through(wave, { direct: 1, modes: [] }), instant(0), step, new Float64Array(count)),
  }));
  const forward = invert(G.map((row, i) => row.map((g, j) => g + (2 * C[i]![j]!) / step)));
  const back = C.map((row, i) => row.map((c, j) => (2 * c) / step - G[i]![j]!));
  const n = G.length;
  let x = new Array<number>(n).fill(0);
  const out = new Float64Array(count);
  for (let k = 1; k < count; k++) {
    const right = back.map((row, i) => {
      let total = inputs.reduce((sum, { b, u }) => sum + b[i]! * (u[k]! + u[k - 1]!), 0);
      for (let j = 0; j < n; j++) total += row[j]! * x[j]!;
      return total;
    });
    x = forward.map((row) => { let total = 0; for (let j = 0; j < n; j++) total += row[j]! * right[j]!; return total; });
    out[k] = x[index(node)]!;
  }
  return out;
}
