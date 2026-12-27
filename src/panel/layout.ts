/**
 * The page has a tall layout and a wide one. The scope looks the same in both.
 * pcb is the corner of the board, and generator holds its output, sync and ground terminals.
 */
export interface Layout {
  /** How much of the width lies left of the scope. Positions count from the left edge of the scope, so they are negative there. */
  out: number;
  w: number;
  h: number;
  pcb: readonly [x: number, y: number];
  generator: readonly (readonly [x: number, y: number])[];
}
export type LayoutName = 'tall' | 'wide';

export const LAYOUTS: Record<LayoutName, Layout> = {
  tall: { w: 1008, h: 762, out: 0, pcb: [464, 618], generator: [[280, 728], [348, 728], [416, 728]] },
  wide: { w: 1264, h: 662, out: 256, pcb: [4, 514], generator: [[-210, 626], [-131, 626], [-52, 626]] },
};
