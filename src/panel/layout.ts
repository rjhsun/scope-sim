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
  tall: { w: 1008, h: 748, pcb: [438, 604], generator: [[274, 714], [335, 714], [396, 714]] },
  wide: { w: 1264, h: 648, pcb: [4, 500], generator: [[1060, 612], [1139, 612], [1218, 612]] },
};
