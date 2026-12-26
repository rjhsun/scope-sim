import type { Bench } from '../bench/bench';
import { $, watch } from './dom';
import { snapshot } from './state';
import type { PanelState, Setup } from './state';

const PATIENCE = 8000;

/** Offers to take back an action that changes many settings at once. */
export function buildUndo(state: PanelState, bench: Bench, restore: (saved: Setup) => void): (action: string, saved: Setup) => void {
  const box = $('undo');
  const button = box.querySelector('button')!;
  let saved: Setup | null = null;
  let after = '';
  let timer = 0;
  const now = () => {
    const { settings, mode, fine } = snapshot(state);
    // A press of the push button leaves nothing to bring back.
    return JSON.stringify([settings, mode, fine, saved?.bench ? { ...bench, presses: 0 } : null]);
  };
  const withdraw = () => { box.hidden = true; saved = null; };

  button.addEventListener('click', () => {
    const back = saved;
    withdraw();
    if (back) restore(back);
  });
  // The offer ends once it would throw away newer changes.
  watch(() => { if (saved && now() !== after) withdraw(); });

  return (action, before) => {
    box.querySelector('span')!.textContent = action;
    box.hidden = false;
    saved = before;
    after = now();
    clearTimeout(timer);
    timer = window.setTimeout(withdraw, PATIENCE);
  };
}
