import { clamp, si, step125 } from '../number';
import type { Command } from '../scope/scope';
import { LIMITS, detail, sampleRate } from '../scope/settings';
import { widenSpan } from '../scope/spectrum';
import { $, el, key, toast, watch } from './dom';
import { knob } from './knob';
import { shownLevel, turnLevel } from './level';
import { COLORS, MATH_COLOR, SOURCES, shownVolts } from './screen';
import { menuName } from './state';
import { columnX } from './tags';
import type { Menu, PanelState } from './state';

export interface PanelActions {
  changed: () => void;
  press: (command: Command) => void;
  open: (menu: Menu) => void;
  toggleMath: () => void;
  autoScale: () => void;
  defaultSetup: () => void;
}

export function buildPanel(state: PanelState, { changed, press, open, toggleMath, autoScale, defaultSetup }: PanelActions): void {
  const settings = () => state.settings;

  /** A key that stays lit in the color of its trace while the trace is on. */
  const traceKey = (label: string, act: () => void, color: string, on: () => boolean, props = {}) => {
    const made = key(label, act, props);
    made.style.setProperty('--lamp', color);
    watch(() => {
      made.classList.toggle('lit', on());
      made.classList.toggle('dim', !on());
      made.ariaPressed = String(on());
    });
    return made;
  };

  // Setup
  $('g-setup').append(key('Auto Scale', autoScale), key('Default Setup', defaultSetup));

  // Horizontal. The knobs work on the zoomed part while Zoom is on.
  const menuKey = (name: 'measure' | 'cursors' | 'acquire' | 'display' | 'utility') => {
    const made = key(menuName(name), () => open(name));
    watch(() => { made.classList.toggle('lit', state.menu === name || (name === 'utility' && (state.menu === 'help' || state.menu === 'reset'))); });
    return made;
  };
  const zoom = key('Zoom', () => {
    const { zoom, tdiv, delay } = settings();
    // Start with the middle fifth of the screen.
    if (!zoom.on) Object.assign(zoom, { tdiv: Math.max(LIMITS.tdiv[0], step125(step125(tdiv, -1), -1)), delay });
    zoom.on = !zoom.on;
    toast(zoom.on ? 'Zoom on' : 'Zoom off');
    changed();
  });
  watch(() => { zoom.classList.toggle('lit', settings().zoom.on); zoom.ariaPressed = String(settings().zoom.on); });
  const moveZoom = (delay: number) => {
    const { zoom } = settings();
    zoom.delay = delay;
    // The part stays inside the screen.
    zoom.delay = detail(settings()).delay;
  };
  $('g-horizontal').append(knob({
    name: 'Time per division', size: 58, marks: 'time', hint: 'Push Fine', text: () => `${si(detail(settings()).tdiv, 's')} per division`, fine: () => state.fine.time,
    turn: (n) => {
      const { zoom } = settings();
      const { tdiv, delay } = detail(settings());
      const next = clamp(state.fine.time ? tdiv * 0.98 ** n : step125(tdiv, -n), LIMITS.tdiv[0], zoom.on ? settings().tdiv : LIMITS.tdiv[1]);
      if (zoom.on) {
        zoom.tdiv = next;
        moveZoom(delay);
      } else {
        settings().tdiv = next;
        widenSpan(settings().math, sampleRate(settings()), next);
      }
      toast(`${zoom.on ? 'Zoom ' : ''}${si(next, 's')}/div`);
      changed();
    },
    push: () => { state.fine.time = !state.fine.time; toast(state.fine.time ? 'Fine time scale' : 'Coarse time scale'); },
  }), knob({
    name: 'Horizontal position', size: 40, marks: 'side', hint: 'Push Zero', travel: 2, quick: true, text: () => si(detail(settings()).delay, 's'),
    turn: (n) => {
      const { tdiv, delay } = detail(settings());
      const next = delay - (n * tdiv) / 20;
      if (settings().zoom.on) moveZoom(next); else settings().delay = next;
      toast(`${settings().zoom.on ? 'Zoom' : 'Trigger'} delay ${si(detail(settings()).delay, 's')}`);
      changed();
    },
    push: () => { if (settings().zoom.on) moveZoom(0); else settings().delay = 0; changed(); },
  }), el('div', { className: 'stack' }, menuKey('acquire'), zoom));

  // Run control
  const run = key('Run/Stop', () => press(state.mode === 'stop' ? 'run' : 'stop'), { ariaLabel: 'Run / Stop' });
  const single = key('Single', () => press('single'));
  watch(() => {
    run.classList.toggle('lit', state.mode !== 'single');
    run.style.setProperty('--lamp', state.mode === 'run' ? '#6fe58a' : '#ff8b80');
    single.classList.toggle('lit', state.mode === 'single');
  });
  $('g-run').append(run, single);

  // Tools
  const math = traceKey('Math', toggleMath, MATH_COLOR, () => settings().math.op !== 'Off');
  $('g-tools').append(menuKey('measure'), menuKey('cursors'), math, menuKey('display'), menuKey('utility'));

  // Vertical
  for (let i = 0; i < 4; i++) {
    const channel = () => settings().channels[i]!;
    const name = `CH${i + 1}`;
    const button = traceKey(String(i + 1), () => {
      // The first press opens the menu of a channel, and the next one turns the channel off.
      channel().on = !(channel().on && state.menu === i);
      state.selected = i;
      open(i);
      changed();
    }, COLORS[i]!, () => channel().on, { ariaLabel: `Channel ${i + 1}` });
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

  // One print serves all four channels, as on a real panel.
  $('g-vertical').append(...['Fine', 'Zero'].map((what) => el('small', { className: `hint shared ${what.toLowerCase()}`, ariaHidden: 'true' }, 'Push', el('br'), what)));

  // Trigger
  const menu = key('Menu', () => open('trigger'), { title: 'Trigger menu' });
  watch(() => { menu.classList.toggle('lit', state.menu === 'trigger'); });
  $('g-trigger').append(knob({
    name: 'Trigger level', size: 40, travel: 2, quick: true, caption: 'Level', hint: 'Push 50%', color: '#ffb25e',
    text: () => `${si(shownLevel(settings()), 'V')} on ${SOURCES[settings().trigger.source]}`,
    turn: (n) => { turnLevel(state, n); changed(); },
    push: () => press('middle'),
  }), menu, key('Force', () => press('force')));

  ['1', '2', '3', '4', 'EXT'].forEach((name, i) => {
    const input = el('div', { className: 'bnc', style: `left:${columnX(i) - 44}px` }, el('span', {}, name));
    // The metal collar of the plug covers the jack, as it does on a real scope.
    input.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 54 54"><circle cx="27" cy="27" r="24.500" fill="#14171b" stroke="${i === 4 ? '#8b94a0' : COLORS[i]}" stroke-width="3.500"/>
      <circle cx="27" cy="27" r="21" fill="url(#steel)" stroke="#4b535d"/><circle cx="27" cy="27" r="18.700" fill="none" stroke="#5d666f" stroke-width="3.600" stroke-dasharray="1.400 1.537"/>
      <circle cx="27" cy="27" r="16.300" fill="url(#steel)" stroke="#6b747e" stroke-width=".8"/><circle cx="27" cy="27" r="12" fill="#23272d" stroke="#4b535d"/></svg>`);
    $('bncs').append(input);
  });
}
