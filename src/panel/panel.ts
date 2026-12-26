import { clamp, si, step125 } from '../number';
import type { Command, Mode } from '../scope/scope';
import { LIMITS } from '../scope/settings';
import type { Settings } from '../scope/settings';
import { $, el, key, toast, watch } from './dom';
import { knob } from './knob';
import { COLORS, SOURCES, shownLevel, shownVolts } from './screen';

/** What the panel shows and does not send to the scope. */
export interface PanelState {
  settings: Settings;
  mode: Mode;
  selected: number;
  levelShown: boolean;
  fine: { time: boolean; channels: boolean[] };
}

export interface PanelActions {
  changed: () => void;
  press: (command: Command) => void;
  theme: () => void;
}

/** Keep the level within 6 divisions of the center, and move it. */
export function setLevel(state: PanelState, level: number): void {
  const { trigger, channels } = state.settings;
  const source = channels[trigger.source];
  if (!source) return;
  trigger.level = clamp(level, (-LIMITS.level - source.pos) * source.scale, (LIMITS.level - source.pos) * source.scale);
  state.levelShown = true;
  toast(`Trigger level ${si(shownLevel(state.settings), 'V')}`, () => { state.levelShown = false; });
}

/** Keys that wait for a later step of the plan. */
const later = (label: string, step: number) => key(label, () => {}, { disabled: true, title: `Arrives in step ${step}`, ariaLabel: `${label}, arrives in step ${step}` });

export function buildPanel(state: PanelState, { changed, press, theme }: PanelActions): void {
  const settings = () => state.settings;

  // Horizontal
  $('g-horizontal').append(knob({
    name: 'Time per division', size: 50, marks: 'time', text: () => `${si(settings().tdiv, 's')} per division`, fine: () => state.fine.time,
    turn: (n) => {
      const { tdiv } = settings();
      settings().tdiv = clamp(state.fine.time ? tdiv * 0.98 ** n : step125(tdiv, -n), ...LIMITS.tdiv);
      toast(`${si(settings().tdiv, 's')}/div`);
      changed();
    },
    push: () => { state.fine.time = !state.fine.time; toast(state.fine.time ? 'Fine time scale' : 'Coarse time scale'); },
  }), knob({
    name: 'Horizontal position', size: 34, marks: 'side', travel: 2, quick: true, text: () => si(settings().delay, 's'),
    turn: (n) => { settings().delay -= (n * settings().tdiv) / 20; toast(`Trigger delay ${si(settings().delay, 's')}`); changed(); },
    push: () => { settings().delay = 0; changed(); },
  }));

  // Run control
  const run = key('Run / Stop', () => press(state.mode === 'stop' ? 'run' : 'stop'));
  const single = key('Single', () => press('single'));
  watch(() => {
    run.classList.toggle('lit', state.mode !== 'single');
    run.style.setProperty('--lamp', state.mode === 'run' ? '#6fe58a' : '#ff8b80');
    single.classList.toggle('lit', state.mode === 'single');
  });
  $('g-run').append(run, single, later('Auto Scale', 4), later('Default Setup', 4));

  // Tools
  for (const [label, step] of [['Measure', 6], ['Cursors', 6], ['Math', 6], ['Acquire', 6], ['Display', 6], ['Help', 8]] as const) $('g-tools').append(later(label, step));
  $('g-tools').append(key('Light/Dark', theme), later('Reset Bench', 5));
  $('g-entry').append(el('div', { className: 'knob idle', style: 'width:46px;height:46px;--ring:#7fb0ff', title: 'Arrives in step 4' }, el('i')));
  for (let i = 0; i < 6; i++) {
    $('soft-labels').append(el('span', { className: 'none' }));
    $('soft-keys').append(key('', () => {}, { disabled: true, ariaLabel: `Softkey ${i + 1}, arrives in step 4` }));
  }

  // Vertical
  for (let i = 0; i < 4; i++) {
    const channel = () => settings().channels[i]!;
    const name = `CH${i + 1}`;
    const button = key(String(i + 1), () => {
      // The first press brings a channel to the front, and the next one turns it off.
      channel().on = !(channel().on && state.selected === i);
      state.selected = i;
      changed();
    }, { ariaLabel: `Channel ${i + 1}` });
    button.style.setProperty('--lamp', COLORS[i]!);
    watch(() => {
      button.classList.toggle('lit', channel().on);
      button.classList.toggle('dim', !channel().on);
      button.ariaPressed = String(channel().on);
    });
    $('g-vertical').append(el('div', { className: 'column' }, knob({
      name: `Channel ${i + 1} volts per division`, size: 50, marks: 'volts', color: COLORS[i]!, fine: () => state.fine.channels[i]!,
      text: () => `${si(shownVolts(settings(), i), 'V')} per division`,
      turn: (n) => {
        const { scale } = channel();
        channel().scale = clamp(state.fine.channels[i] ? scale * 0.98 ** n : step125(scale, -n), ...LIMITS.scale);
        toast(`${name} ${si(shownVolts(settings(), i), 'V')}/div`);
        changed();
      },
      push: () => { state.fine.channels[i] = !state.fine.channels[i]; toast(`${name} ${state.fine.channels[i] ? 'fine' : 'coarse'} scale`); },
    }), button, knob({
      name: `Channel ${i + 1} position`, size: 32, marks: 'height', color: COLORS[i]!, travel: 2, quick: true, text: () => `${channel().pos.toFixed(2)} divisions`,
      turn: (n) => {
        channel().pos = clamp(Math.round((channel().pos + n * 0.05) * 100) / 100, -LIMITS.pos, LIMITS.pos);
        toast(`${name} position ${si(channel().pos * shownVolts(settings(), i), 'V')}`);
        changed();
      },
      push: () => { channel().pos = 0; changed(); },
    })));
  }

  // Trigger
  const modes = (['Auto', 'Normal'] as const).map((name) => el('span', {}, name));
  const mode = key('', () => {
    const { trigger } = settings();
    trigger.mode = trigger.mode === 'Auto' ? 'Normal' : 'Auto';
    toast(`${trigger.mode} trigger mode`);
    changed();
  });
  mode.classList.add('mode');
  mode.append(...modes);
  watch(() => {
    modes.forEach((half) => half.classList.toggle('on', half.textContent === settings().trigger.mode));
    mode.title = mode.ariaLabel = `Trigger mode, ${settings().trigger.mode}`;
  });
  $('g-trigger').append(knob({
    name: 'Trigger level', size: 38, travel: 2, quick: true, caption: 'Level', color: '#ffb25e',
    text: () => `${si(shownLevel(settings()), 'V')} on ${SOURCES[settings().trigger.source]}`,
    turn: (n) => {
      const { trigger, channels } = settings();
      setLevel(state, trigger.level + (n * (channels[trigger.source]?.scale ?? 1)) / 20);
      changed();
    },
    push: () => press('middle'),
  }), later('Menu', 4), mode, key('Force', () => press('force')));

  ['1', '2', '3', '4', 'EXT'].forEach((name, i) => {
    const input = el('div', { className: 'bnc', style: `left:${554 + 88 * i}px` }, el('span', {}, name));
    input.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="19" fill="none" stroke="${i === 4 ? '#8b94a0' : COLORS[i]}" stroke-width="2.500"/>
      <path d="M21 4l14.700 8.500v17L21 38 6.300 29.500v-17z" fill="url(#steel)" stroke="#59626d" stroke-width=".8"/><circle cx="21" cy="21" r="12.500" fill="url(#steel)" stroke="#4b535d"/><circle cx="21" cy="21" r="8" fill="#1b1e23"/><circle cx="21" cy="21" r="2.500" fill="#e2c264"/></svg>`);
    $('bncs').append(input);
  });
}
