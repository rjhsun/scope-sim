import { clamp, si } from '../number';
import { LIMITS } from '../scope/settings';
import type { Settings } from '../scope/settings';
import { MESSAGE_TIME, toast } from './dom';
import type { PanelState } from './state';

/** Probe ratio of the trigger source. It scales the level that the learner reads. */
export const triggerRatio = ({ trigger, channels }: Settings): number => channels[trigger.source]?.ratio ?? (trigger.source === 4 ? trigger.ext : 1);
export const shownLevel = (settings: Settings): number => settings.trigger.level * triggerRatio(settings);

/** Keep the level within 6 divisions of the center, or within the range of EXT. */
export function limitLevel({ trigger, channels }: Settings): void {
  const source = channels[trigger.source];
  const [low, high] = source ? [(-LIMITS.level - source.pos) * source.scale, (LIMITS.level - source.pos) * source.scale] : [-LIMITS.ext, LIMITS.ext];
  trigger.level = clamp(trigger.level, low, high);
}

let timer = 0;
/** Set the level in volts at the input, and show it for a moment. */
export function setLevel(state: PanelState, level: number): void {
  const { settings } = state;
  const { trigger } = settings;
  if (trigger.source === 5) { toast('Line has no trigger level'); return; }
  trigger.level = level;
  limitLevel(settings);
  // Only a channel shares its volts with the grid, so EXT gets a readout without a line.
  state.levelShown = trigger.source < 4;
  clearTimeout(timer);
  timer = window.setTimeout(() => { state.levelShown = false; }, MESSAGE_TIME);
  toast(`${trigger.source === 4 ? 'EXT trigger' : 'Trigger'} level ${si(shownLevel(settings), 'V')}`);
}

/** Turn the level knob. */
export function turnLevel(state: PanelState, steps: number): void {
  const { trigger, channels } = state.settings;
  setLevel(state, trigger.level + (steps * (channels[trigger.source]?.scale ?? 1 / trigger.ext)) / 20);
}
