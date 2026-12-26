import type { Bench } from '../bench/bench';
import type { Mode } from '../scope/scope';
import type { Settings } from '../scope/settings';

/** A channel number from 0 to 3, or a named menu. */
export type Menu = number | 'trigger' | 'measure' | 'cursors' | 'math' | 'acquire' | 'display';
export const menuName = (menu: Menu): string => (typeof menu === 'number' ? `Channel ${menu + 1}` : menu[0]!.toUpperCase() + menu.slice(1));

/** What an undo brings back. */
export interface Setup {
  settings: Settings;
  mode: Mode;
  /** The channel on top. */
  selected: number;
  menu: Menu;
  /** Which scale knobs take fine steps. */
  fine: { time: boolean; channels: boolean[]; center: boolean };
  /** Only Reset Bench changes the bench. */
  bench?: Bench;
}

/** What the panel shows. The scope gets only the settings. */
export interface PanelState extends Omit<Setup, 'bench'> {
  levelShown: boolean;
  /** Sample rate of what is on the screen. */
  rate: number;
}

export const coarse = (): Setup['fine'] => ({ time: false, channels: [false, false, false, false], center: false });

export const snapshot = ({ settings, mode, selected, menu, fine }: PanelState): Setup => structuredClone({ settings, mode, selected, menu, fine });
