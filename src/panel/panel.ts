import { clamp, si, step125 } from '../number';
import type { Command } from '../scope/scope';
import { LIMITS, sampleRate } from '../scope/settings';
import { widenSpan } from '../scope/spectrum';
import { $, el, key, toast, watch } from './dom';
import { knob } from './knob';
import { shownLevel, turnLevel } from './level';
import { COLORS, SOURCES, shownVolts } from './screen';
import { menuName } from './state';
import { columnX } from './tags';
import type { Menu, PanelState } from './state';

export interface PanelActions {
  changed: () => void;
  press: (command: Command) => void;
  open: (menu: Menu) => void;
  autoScale: () => void;
  defaultSetup: () => void;
}

export function buildPanel(state: PanelState, { changed, press, open, autoScale, defaultSetup }: PanelActions): void {
  const settings = () => state.settings;

  // Horizontal
  $('g-horizontal').append(knob({
    name: 'Time per division', size: 58, marks: 'time', text: () => `${si(settings().tdiv, 's')} per division`, fine: () => state.fine.time,
    turn: (n) => {
      const { tdiv } = settings();
      settings().tdiv = clamp(state.fine.time ? tdiv * 0.98 ** n : step125(tdiv, -n), ...LIMITS.tdiv);
      widenSpan(settings().math, sampleRate(settings()), settings().tdiv);
      toast(`${si(settings().tdiv, 's')}/div`);
      changed();
    },
    push: () => { state.fine.time = !state.fine.time; toast(state.fine.time ? 'Fine time scale' : 'Coarse time scale'); },
  }), knob({
    name: 'Horizontal position', size: 40, marks: 'side', travel: 2, quick: true, text: () => si(settings().delay, 's'),
    turn: (n) => { settings().delay -= (n * settings().tdiv) / 20; toast(`Trigger delay ${si(settings().delay, 's')}`); changed(); },
    push: () => { settings().delay = 0; changed(); },
  }));

  // Run control
  const run = key('Run\nStop', () => press(state.mode === 'stop' ? 'run' : 'stop'), { className: 'key large split', ariaLabel: 'Run / Stop' });
  const single = key('Single', () => press('single'), { className: 'key large' });
  watch(() => {
    run.classList.toggle('lit', state.mode !== 'single');
    run.style.setProperty('--lamp', state.mode === 'run' ? '#6fe58a' : '#ff8b80');
    single.classList.toggle('lit', state.mode === 'single');
  });
  $('g-run').append(key('Auto\nScale', autoScale, { ariaLabel: 'Auto Scale' }), key('Default\nSetup', defaultSetup, { ariaLabel: 'Default Setup' }), run, single);

  // Tools
  for (const name of ['measure', 'cursors', 'math', 'acquire', 'display', 'utility'] as const) {
    const tool = key(menuName(name), () => open(name));
    watch(() => { tool.classList.toggle('lit', state.menu === name || (name === 'utility' && (state.menu === 'help' || state.menu === 'reset'))); });
    $('g-tools').append(tool);
  }

  // Vertical
  for (let i = 0; i < 4; i++) {
    const channel = () => settings().channels[i]!;
    const name = `CH${i + 1}`;
    const button = key(String(i + 1), () => {
      // The first press opens the menu of a channel, and the next one turns the channel off.
      channel().on = !(channel().on && state.menu === i);
      state.selected = i;
      open(i);
      changed();
    }, { ariaLabel: `Channel ${i + 1}` });
    button.style.setProperty('--lamp', COLORS[i]!);
    watch(() => {
      button.classList.toggle('lit', channel().on);
      button.classList.toggle('dim', !channel().on);
      button.ariaPressed = String(channel().on);
    });
    $('g-vertical').append(el('div', { className: 'column' }, knob({
      name: `Channel ${i + 1} volts per division`, size: 58, marks: 'volts', color: COLORS[i]!, fine: () => state.fine.channels[i]!,
      text: () => `${si(shownVolts(settings(), i), 'V')} per division`,
      turn: (n) => {
        const { scale } = channel();
        channel().scale = clamp(state.fine.channels[i] ? scale * 0.98 ** n : step125(scale, -n), ...LIMITS.scale);
        toast(`${name} ${si(shownVolts(settings(), i), 'V')}/div`);
        changed();
      },
      push: () => { state.fine.channels[i] = !state.fine.channels[i]; toast(`${name} ${state.fine.channels[i] ? 'fine' : 'coarse'} scale`); },
    }), button, knob({
      name: `Channel ${i + 1} position`, size: 40, marks: 'height', color: COLORS[i]!, travel: 2, quick: true, text: () => `${channel().pos.toFixed(2)} divisions`,
      turn: (n) => {
        channel().pos = clamp(Math.round((channel().pos + n * 0.05) * 100) / 100, -LIMITS.pos, LIMITS.pos);
        toast(`${name} position ${si(channel().pos * shownVolts(settings(), i), 'V')}`);
        changed();
      },
      push: () => { channel().pos = 0; changed(); },
    })));
  }

  // Trigger
  const menu = key('Menu', () => open('trigger'), { title: 'Trigger menu' });
  watch(() => { menu.classList.toggle('lit', state.menu === 'trigger'); });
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
    name: 'Trigger level', size: 40, travel: 2, quick: true, caption: 'Level', color: '#ffb25e',
    text: () => `${si(shownLevel(settings()), 'V')} on ${SOURCES[settings().trigger.source]}`,
    turn: (n) => { turnLevel(state, n); changed(); },
    push: () => press('middle'),
  }), menu, mode, key('Force', () => press('force')));

  ['1', '2', '3', '4', 'EXT'].forEach((name, i) => {
    const input = el('div', { className: 'bnc', style: `left:${columnX(i) - 44}px` }, el('span', {}, name));
    // The metal collar of the plug covers the jack, as it does on a real scope.
    input.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="24.500" fill="#14171b" stroke="${i === 4 ? '#8b94a0' : COLORS[i]}" stroke-width="3.500"/>
      <circle cx="27" cy="27" r="21" fill="url(#steel)" stroke="#4b535d"/><circle cx="27" cy="27" r="18.700" fill="none" stroke="#5d666f" stroke-width="3.600" stroke-dasharray="1.400 1.537"/>
      <circle cx="27" cy="27" r="16.300" fill="url(#steel)" stroke="#6b747e" stroke-width=".8"/><circle cx="27" cy="27" r="12" fill="#23272d" stroke="#4b535d"/></svg>`);
    $('bncs').append(input);
  });
}
