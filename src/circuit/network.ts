import { add, divide, magnitude, multiply, real, scale, subtract, tau } from './complex';
import type { Complex } from './complex';
import { balance, dot, eigenvalues, factor, times, transpose } from './matrix';
import type { Matrix, Vector } from './matrix';

/** residue / (s − pole). A pole with an imaginary part also stands for its mirror image. */
export interface Mode {
  pole: Complex;
  residue: Complex;
}

/** How an output follows a source. The direct part has no delay. */
export interface Response {
  direct: number;
  modes: Mode[];
}

/** Gain and phase shift at a frequency in hertz. */
export const gainAt = (response: Response, freq: number): Complex => transfer(response, { re: 0, im: tau * freq });

function transfer({ direct, modes }: Response, s: Complex): Complex {
  let total = real(direct);
  for (const { pole, residue } of modes) {
    total = add(total, divide(residue, subtract(s, pole)));
    if (pole.im !== 0) total = add(total, divide({ re: residue.re, im: -residue.im }, subtract(s, { re: pole.re, im: -pole.im })));
  }
  return total;
}

/** Rates in the middle of the range that matters, from AC coupling to the bandwidth of the scope. */
const PIVOT = 1e6;
/** Anything faster than this settles at once. */
const FASTEST = 1e13;

/** A linear circuit. Nodes come into being by name. The node 'gnd' is the reference. */
export class Network {
  private readonly nodes = new Map<string, number>();
  private readonly sources = new Map<string, number>();
  private readonly fixed: [row: number, column: number, value: number][] = [];
  private readonly dynamic: [row: number, column: number, value: number][] = [];
  private size = 0;

  resistor(a: string, b: string, ohms: number): this {
    return this.pair(this.fixed, a, b, 1 / ohms);
  }

  capacitor(a: string, b: string, farads: number): this {
    return this.pair(this.dynamic, a, b, farads);
  }

  inductor(a: string, b: string, henries: number): this {
    const branch = this.branch(a, b);
    this.dynamic.push([branch, branch, -henries]);
    return this;
  }

  /** An ideal voltage source from b to a. */
  source(name: string, a: string, b = 'gnd'): this {
    if (this.sources.has(name)) throw new Error(`Source ${name} exists already.`);
    this.sources.set(name, this.branch(a, b));
    return this;
  }

  /** An ideal amplifier. Its output drives out against gnd and its inputs draw no current. */
  amplifier(out: string, plus: string, minus: string, gain: number): this {
    const branch = this.branch(out, 'gnd');
    this.put(this.fixed, branch, this.node(plus), -gain);
    this.put(this.fixed, branch, this.node(minus), gain);
    return this;
  }

  has(node: string): boolean {
    return this.nodes.has(node);
  }

  /** The equations G·x + C·x′ = b·u, for a check by direct integration. */
  equations(): { G: number[][]; C: number[][]; column: (source: string) => number[]; index: (node: string) => number } {
    const build = (stamps: typeof this.fixed) => {
      const matrix = Array.from({ length: this.size }, () => new Array<number>(this.size).fill(0));
      for (const [row, column, value] of stamps) matrix[row]![column]! += value;
      return matrix;
    };
    return {
      G: build(this.fixed),
      C: build(this.dynamic),
      column: (source) => {
        const row = this.sources.get(source);
        if (row === undefined) throw new Error(`There is no source ${source}.`);
        return Array.from({ length: this.size }, (_, i) => (i === row ? 1 : 0));
      },
      index: (node) => this.known(node),
    };
  }

  /**
   * Find how the voltage from minus to plus follows each source.
   *
   * With the pivot s₀ and M = (G + s₀C)⁻¹C, every response is l·(1 + (s − s₀)M)⁻¹·(G + s₀C)⁻¹b.
   * An eigenvalue m of M then gives the pole s₀ − 1/m.
   */
  respond(plus: string, minus = 'gnd'): Map<string, Response> {
    let worst = Infinity;
    // Two equal poles have no separate modes. A tiny change of the parts tells them apart.
    for (const nudge of [0, 1e-7, 1e-6, 1e-5]) {
      const { responses, error } = this.solve(plus, minus, nudge);
      if (error < Math.max(1e-7, 10 * nudge)) return responses;
      worst = Math.min(worst, error);
    }
    throw new Error(`The circuit response is off by ${worst.toExponential(1)}.`);
  }

  private solve(plus: string, minus: string, nudge: number): { responses: Map<string, Response>; error: number } {
    const { G, C } = this.equations();
    if (nudge) C.forEach((row, i) => row.forEach((value, j) => { row[j] = value * (1 + nudge * (((i * j + i + j) * 0.618034) % 1)); }));
    const at = (s: Complex): Matrix => G.map((row, i) => row.map((g, j) => add(real(g), scale(s, C[i]![j]!))));
    const read: Vector = G.map(() => real(0));
    if (plus !== 'gnd') read[this.known(plus)] = real(1);
    if (minus !== 'gnd') read[this.known(minus)] = subtract(read[this.known(minus)]!, real(1));

    const atPivot = factor(at(real(PIVOT)));
    const columns = C.map((_, j) => atPivot(C.map((row) => real(row[j]!))));
    const { matrix, d } = balance(C.map((_, i) => columns.map((column) => column[i]!.re)));
    const M: Matrix = matrix.map((row) => row.map(real));
    const mirrored = transpose(M);
    const left = read.map((value, i) => scale(value, d[i]!));
    const starts = [...this.sources].map(([name, row]) => {
      const drive = atPivot(G.map((_, i) => real(i === row ? 1 : 0)));
      return { name, row, right: drive.map((value, i) => scale(value, 1 / d[i]!)) };
    });

    const responses = new Map<string, Response>(starts.map(({ name, right }) => [name, { direct: dot(left, right).re, modes: [] }]));
    for (const guess of eigenvalues(matrix)) {
      if (magnitude(guess) < 1 / FASTEST || guess.im < -1e-9 * magnitude(guess)) continue;
      const straight = Math.abs(guess.im) <= 1e-9 * magnitude(guess);
      const start = straight ? real(guess.re) : guess;
      const right = eigenvector(M, start);
      const other = eigenvector(mirrored, start);
      const size = dot(other, right);
      // The two vectors together sharpen the eigenvalue.
      const value = divide(dot(other, times(M, right)), size);
      const pole = subtract(real(PIVOT), divide(real(1), straight ? real(value.re) : value));
      const seen = divide(dot(left, right), size);
      for (const { name, right: drive } of starts) {
        const share = multiply(seen, dot(other, drive));
        const response = responses.get(name)!;
        response.direct -= straight ? share.re : 2 * share.re;
        const residue = divide(share, value);
        response.modes.push({ pole, residue: straight ? real(residue.re) : residue });
      }
    }

    // Compare with a direct solution over the whole range of frequencies.
    let error = 0;
    for (let decade = -1; decade <= 9; decade++) {
      const s = { re: 0, im: tau * 10 ** decade };
      const solveHere = factor(at(s));
      for (const { name, row } of starts) {
        const exact = dot(read, solveHere(G.map((_, i) => real(i === row ? 1 : 0))));
        error = Math.max(error, magnitude(subtract(exact, transfer(responses.get(name)!, s))) || 0);
        if (!Number.isFinite(exact.re)) error = Infinity;
      }
    }
    for (const response of responses.values()) {
      // A mode that a source cannot reach, or the output cannot see, only costs time.
      response.modes = response.modes.filter(({ pole, residue }) => magnitude(residue) > 1e-13 * magnitude(pole));
      if (Math.abs(response.direct) < 1e-13) response.direct = 0;
      if (response.modes.some(({ pole }) => !(pole.re < 0))) error = Infinity;
    }
    return { responses, error };
  }

  private node(name: string): number {
    if (name === 'gnd') return -1;
    let index = this.nodes.get(name);
    if (index === undefined) this.nodes.set(name, index = this.size++);
    return index;
  }

  private known(name: string): number {
    const index = this.nodes.get(name);
    if (index === undefined) throw new Error(`There is no node ${name}.`);
    return index;
  }

  private put(stamps: typeof this.fixed, row: number, column: number, value: number): void {
    if (row >= 0 && column >= 0) stamps.push([row, column, value]);
  }

  private pair(stamps: typeof this.fixed, a: string, b: string, value: number): this {
    const [i, j] = [this.node(a), this.node(b)];
    this.put(stamps, i, i, value);
    this.put(stamps, j, j, value);
    this.put(stamps, i, j, -value);
    this.put(stamps, j, i, -value);
    return this;
  }

  /** Add an unknown current from a to b, and a row for the voltage across it. */
  private branch(a: string, b: string): number {
    const [i, j] = [this.node(a), this.node(b)];
    const branch = this.size++;
    this.put(this.fixed, i, branch, 1);
    this.put(this.fixed, j, branch, -1);
    this.put(this.fixed, branch, i, 1);
    this.put(this.fixed, branch, j, -1);
    return branch;
  }
}

/** Inverse iteration. The guess is close, so a few rounds settle it. */
function eigenvector(m: Matrix, value: Complex): Vector {
  const near = scale(value, 1 + 1e-13);
  const solve = factor(m.map((row, i) => row.map((entry, j) => (i === j ? subtract(entry, near) : entry))));
  let x: Vector = m.map((_, i) => ({ re: 1 + ((i * 0.618034) % 1), im: (i * 0.414214) % 1 }));
  for (let round = 0; round < 3; round++) {
    x = solve(x);
    const size = Math.max(...x.map(magnitude));
    x = x.map((entry) => scale(entry, 1 / size));
  }
  return x;
}
