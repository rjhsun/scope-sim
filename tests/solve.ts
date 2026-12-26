import { expect, test } from 'vitest';
import { BOARDS, TERMINALS } from '../src/bench/boards';
import type { BoardName } from '../src/bench/boards';
import { inputsFor } from '../src/bench/inputs';
import { valueAt } from '../src/circuit/signal';
import { instant } from '../src/signals/time';
import { benchWith } from './lab';

/** Slow, so each board has its own test file and they run side by side. */
export function solveBoards(boards: readonly BoardName[]): void {
  const start = instant(20);
  test.each(boards)('every circuit on the %s board solves with every probe, ground and load', (board) => {
    let count = 0;
    const points = BOARDS[board];
    {
      for (const { id: tip } of [...points.filter(({ pad }) => !pad), ...TERMINALS]) {
        for (const probe of [{ ten: true, trim: 0.22 }, { ten: true, trim: -0.4 }, { ten: true, trim: 0.4 }, { ten: false }]) {
          for (const ground of [{ clip: points.find(({ node }) => node === 'gnd')!.id }, { spring: true }, {}, { clip: points[4]!.id }]) {
            const bench = benchWith(board, { tip, ...probe, ...ground }, { tip, ten: false }, { tip: points[2]!.id, trim: -0.18 });
            for (const coupling of ['DC', 'AC'] as const) {
              const front = { coupling, limit: count % 4 > 1, invert: false } as const;
              const signal = inputsFor(bench, [front, front, front, front])[0]!;
              expect(Number.isFinite(valueAt(signal, start))).toBe(true);
              count++;
            }
          }
        }
      }
    }
    expect(count).toBeGreaterThan(200);
  }, 30000);
}
