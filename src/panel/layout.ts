/**
 * The page has a tall layout and a wide one. The scope looks the same in both.
 * pcb is the corner of the board, and generator holds its output, sync and ground terminals.
 */
export interface Layout {
  w: number;
  h: number;
  pcb: readonly [x: number, y: number];
  generator: readonly (readonly [x: number, y: number])[];
}
export type LayoutName = 'tall' | 'wide';

export const LAYOUTS: Record<LayoutName, Layout> = {
  tall: { w: 1008, h: 762, pcb: [438, 618], generator: [[274, 728], [335, 728], [396, 728]] },
  wide: { w: 1264, h: 662, pcb: [4, 514], generator: [[1060, 626], [1139, 626], [1218, 626]] },
};
