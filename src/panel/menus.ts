import { clamp, reading, si, step125 } from '../number';
import { MEASURES, isPaired } from '../scope/measure';
import type { MeasureType } from '../scope/measure';
import { PULSE_LIMITS, SHORTEST_HOLDOFF, detail } from '../scope/settings';
import type { Settings } from '../scope/settings';
import { WINDOWS, clampCenter, spanOf, startSpan, turnSpan } from '../scope/spectrum';
import type { WindowName } from '../scope/spectrum';
import { cursorAxes, fetchCursor, inHertz, mathUnit, placeCursors } from './cursors';
import { $, el, key, refresh, toast, watch } from './dom';
import { knob } from './knob';
import { limitLevel } from './level';
import { SCREEN, SOURCES, shownVolts } from './screen';
import { menuName } from './state';
import type { Menu, PanelState } from './state';

/** A softkey that picks from a list. */
interface Choice {
  label: string;
  names: readonly string[];
  index: () => number;
  pick: (index: number) => void;
}
/** A softkey for a number that Entry turns. */
interface Dial {
  label: string;
  text: () => string;
  turn: (steps: number) => void;
  /** One step for each notch of Entry, for settings with few steps. */
  slow?: boolean;
  /** Runs when the softkey is pressed. */
  focus?: () => void;
  /** Runs when Entry is pushed. */
  push?: () => void;
}
/** A softkey that acts at once. */
interface Action {
  label: string;
  text?: () => string;
  press: () => void;
  /** Whether what the softkey shows is on the screen now. */
  on?: () => boolean;
}
type Item = Choice | Dial | Action;

const isChoice = (item: Item | undefined): item is Choice => item !== undefined && 'names' in item;
const isAction = (item: Item | undefined): item is Action => item !== undefined && 'press' in item;
const textOf = (item: Item) => (isChoice(item) ? item.names[item.index()]! : item.text?.() ?? '');

/** A choice that sets one property. */
function field<T extends object, K extends keyof T>(label: string, object: T, name: K, options: readonly T[K][], names: readonly string[] = options.map(String)): Choice {
  return { label, names, index: () => options.indexOf(object[name]), pick: (i) => { object[name] = options[i]!; } };
}
/** The same choice with something to do after it. */
const then = (choice: Choice, act: () => void): Choice => ({ ...choice, pick: (i) => { choice.pick(i); act(); } });

/** Grow by about 10 percent for each step, in three digits. */
const grow = (value: number, steps: number, [low, high]: readonly [number, number]): number => clamp(Number((value * 1.1 ** steps).toPrecision(3)), low, high);

/** Marks what Entry can turn, on the panel and on the softkeys. */
const TURN = '<svg viewBox="0 0 12 12"><path d="M9.6 7.300a4 4 0 1 1-.6-3.600M9.500 .8v3.200H6.300"/></svg>';
const OFF_ON = ['Off', 'On'];
const RATIOS = ['1x', '10x'];
const CHANNELS = SOURCES.slice(0, 4);
const MOST_READINGS = 4;
const MATH_LIMITS = [1e-3, 1e3] as const;

/** Softkeys below the screen. The last one is Back. A longer menu keeps it for the next page, and the last page has Back beside it. */
const KEYS = 6;

const HELP = ['Knobs', 'Keys', 'Probes'];

export interface PageActions {
  isDark: () => boolean;
  setDark: (dark: boolean) => void;
  /** Empty the screen of the scope. */
  clear: () => void;
  /** Bring the scope and the bench back to the start. */
  reset: () => void;
}

export interface Menus {
  open: (menu: Menu) => void;
  /** Press the Math key. */
  toggleMath: () => void;
}

/** Build the softkeys and the Entry knob. */
export function buildMenus(state: PanelState, changed: () => void, { isDark, setDark, clear, reset }: PageActions): Menus {
  const pop = $('pop');
  /** What had the focus before the list took it. */
  let origin: HTMLElement | null = null;
  /** The softkey that Entry adjusts. */
  let active: number | null = null;
  let page = 0;
  /** The part of Help on show. */
  let topic = 0;
  /** The menu that Back closed. Any softkey opens it again. */
  let closed: Menu = 0;
  let timer = 0;
  /** What the Measure menu adds next. */
  const next: { source: number; type: MeasureType; to: number } = { source: 0, type: 'Frequency', to: 1 };

  function addReading(): void {
    const { source, type } = next;
    const to = isPaired(type) ? next.to : null;
    const { channels, measures } = state.settings;
    if (to === source) { toast('Choose two different sources'); return; }
    const off = [source, to].find((i) => i !== null && !channels[i]!.on);
    if (off !== undefined) toast(`CH${off! + 1} is off`);
    if (measures.some((each) => each.source === source && each.type === type && each.to === to)) return;
    state.settings.measures = [...measures, { source, type, to }].slice(-MOST_READINGS);
  }

  function turnCenter(steps: number): void {
    const { math } = state.settings;
    if (!math.span) { toast('Reduce Span to move Center'); return; }
    math.center = clampCenter(math.center + (steps * math.span) / (state.fine.center ? 100 : 10), math.span, state.rate);
  }

  /** A new function starts with a scale that suits its channels. The same one keeps its scale and position. */
  function setMath(op: Settings['math']['op'], fresh = true): void {
    const { settings } = state;
    const { math, cursors } = settings;
    const before = inHertz(settings);
    math.op = op;
    if (op !== 'Off' && fresh) {
      const [a, b] = [shownVolts(settings, math.a), shownVolts(settings, math.b)];
      Object.assign(math, { last: op, used: true, pos: 0, scale: clamp(op === 'A × B' ? a * b : a, ...MATH_LIMITS) });
      if (op === 'FFT' && !math.span) startSpan(math, state.rate, settings.tdiv);
    }
    if (cursors.source === 4) placeCursors(detail(settings), state.rate, before !== inHertz(settings));
  }
  /** Like a channel key, the first press turns the trace on and opens its menu. The next one turns the trace off. */
  function toggleMath(): void {
    const { op, last, used } = state.settings.math;
    if (op === 'Off') setMath(last, !used); else if (state.menu === 'math') setMath('Off');
    open('math');
    changed();
  }

  function itemsOf(): (Item | undefined)[] {
    const { settings, menu } = state;
    const { trigger, channels, math, acquire, cursors, display } = settings;
    if (typeof menu === 'number') {
      const channel = channels[menu]!;
      return [
        field('Coupling', channel, 'coupling', ['DC', 'AC']),
        field('20 MHz limit', channel, 'limit', [false, true], OFF_ON),
        field('Invert', channel, 'invert', [false, true], OFF_ON),
        field('Probe', channel, 'ratio', [1, 10], RATIOS),
      ];
    }
    switch (menu) {
      case 'none': return [];
      case 'trigger': return [
        field('Trigger type', trigger, 'type', ['Edge', 'Pulse width']),
        then(field('Source', trigger, 'source', [0, 1, 2, 3, 4, 5], SOURCES), () => limitLevel(settings)),
        ...(trigger.type === 'Edge' ? [field('Slope', trigger, 'slope', ['Rising', 'Falling', 'Either'])] : [
          field('Polarity', trigger, 'polarity', ['Positive', 'Negative']),
          field('When', trigger, 'when', ['Shorter', 'Longer']),
          { label: 'Time', text: () => si(trigger.width, 's'), turn: (n: number) => { trigger.width = grow(trigger.width, n, PULSE_LIMITS); } },
        ]),
        field('Mode', trigger, 'mode', ['Auto', 'Normal']),
        field('Coupling', trigger, 'coupling', ['DC', 'LF reject', 'HF reject']),
        { label: 'Holdoff', text: () => si(trigger.holdoff, 's'), turn: (n) => { trigger.holdoff = grow(trigger.holdoff, n, [SHORTEST_HOLDOFF, 1]); } },
        ...(trigger.source === 4 ? [field('EXT probe', trigger, 'ext', [1, 10], RATIOS)] : []),
      ];
      case 'measure': return [
        field(isPaired(next.type) ? 'Source 1' : 'Source', next, 'source', [0, 1, 2, 3], CHANNELS),
        field('Type', next, 'type', Object.keys(MEASURES) as MeasureType[]),
        ...(isPaired(next.type) ? [field('Source 2', next, 'to', [0, 1, 2, 3], CHANNELS)] : []),
        { label: 'Readout', text: () => 'Add', press: addReading },
        { label: 'Readouts', text: () => 'Clear all', press: () => { settings.measures = []; } },
      ];
      case 'cursors': {
        const cursor = (axis: 'x' | 'y', i: 0 | 1): Dial => ({
          label: `${axis.toUpperCase()}${i + 1}`,
          text: () => { const { unit, factor } = cursorAxes(detail(settings), state.rate)[axis]; return cursors.on ? reading(cursors[axis][i] * factor, unit) : '---'; },
          turn: (n) => { if (cursors.on) cursors[axis][i] += n * cursorAxes(detail(settings), state.rate)[axis].step; else toast('Choose a source first'); },
          focus: () => fetchCursor(detail(settings), state.rate, axis, i),
          // Entry steps through the four cursors.
          push: () => { active = active === 4 ? 1 : active! + 1; const item = itemsOf()[active]; if (item && 'focus' in item) item.focus?.(); },
        });
        return [
          {
            label: 'Source', names: ['Off', ...CHANNELS, 'Math'], index: () => (cursors.on ? cursors.source + 1 : 0),
            pick: (i) => {
              const [was, before] = [cursors.on, inHertz(settings)];
              cursors.on = i > 0;
              if (!cursors.on) return;
              cursors.source = i - 1;
              // A frequency means nothing on a time axis, so such a change moves both pairs.
              placeCursors(detail(settings), state.rate, !was || before !== inHertz(settings));
            },
          },
          cursor('x', 0), cursor('x', 1), cursor('y', 0), cursor('y', 1),
        ];
      }
      case 'math': return [
        // A new function turns the trace on.
        then(field('Function', math, 'last', ['A + B', 'A − B', 'A × B', 'FFT']), () => setMath(math.last)),
        field(math.last === 'FFT' ? 'Source' : 'Source A', math, 'a', [0, 1, 2, 3], CHANNELS),
        ...(math.last === 'FFT' ? [
          { label: 'Span', slow: true, text: () => (math.span ? si(math.span, 'Hz') : 'Full'), turn: (n: number) => turnSpan(math, state.rate, settings.tdiv, n) },
          { label: 'Center', slow: !state.fine.center, text: () => si(spanOf(math, state.rate).center, 'Hz'), turn: turnCenter, push: () => { state.fine.center = !state.fine.center; toast(state.fine.center ? 'Fine center' : 'Coarse center'); } },
          { label: 'Scale', slow: true, text: () => `${math.db} dB/`, turn: (n: number) => { math.db = clamp(step125(math.db, -n), 1, 20); } },
          { label: 'Top level', text: () => reading(math.top, 'dBV'), turn: (n: number) => { math.top = clamp(math.top + n, -100, 60); } },
          field('Window', math, 'window', Object.keys(WINDOWS) as WindowName[]),
        ] : [
          field('Source B', math, 'b', [0, 1, 2, 3], CHANNELS),
          { label: 'Scale', slow: true, text: () => `${si(math.scale, mathUnit(settings))}/`, turn: (n: number) => { math.scale = clamp(step125(math.scale, -n), ...MATH_LIMITS); } },
          { label: 'Position', text: () => `${math.pos.toFixed(1).replace('-', '−')} div`, turn: (n: number) => { math.pos = clamp(Math.round((math.pos + n * 0.1) * 10) / 10, -8, 8); } },
        ]),
      ];
      case 'acquire': return [
        field('Mode', acquire, 'mode', ['Sample', 'Peak detect', 'Average']),
        field('Memory', settings, 'memory', [1e4, 1e5], ['10k', '100k']),
        ...(acquire.mode === 'Average' ? [field('Averages', acquire, 'count', [4, 16, 64, 256])] : []),
      ];
      case 'display': return [
        { label: 'Trace', text: () => `${display.trace}%`, turn: (n) => { display.trace = clamp(display.trace + 5 * n, 10, 100); } },
        { label: 'Grid', text: () => `${display.grid}%`, turn: (n) => { display.grid = clamp(display.grid + 5 * n, 0, 100); } },
        field('Persistence', display, 'persist', [false, true], OFF_ON),
        { label: 'Clear', press: clear },
      ];
      case 'utility': return [
        { label: 'Help', text: () => 'Controls', press: () => { topic = 0; open('help'); } },
        { label: 'Theme', names: ['Light', 'Dark'], index: () => Number(isDark()), pick: (i) => setDark(i === 1) },
        { label: 'Reset', text: () => 'Everything', press: () => open('reset') },
      ];
      case 'help': return [
        ...HELP.map((label, i) => ({ label, on: () => topic === i, press: () => { topic = i; } })),
      ];
      // The third softkey stays empty, so a double press on Reset does not confirm it.
      case 'reset': return [
        { label: 'Reset', press: reset },
        { label: 'Cancel', press: () => open('utility') },
      ];
    }
  }
  /** Leave Help or the open menu. */
  const BACK: Action = {
    label: 'Back',
    press: () => {
      if (state.menu === 'help') { open('utility'); return; }
      closed = state.menu;
      open('none');
    },
  };
  /** The softkeys on show. */
  function keys(): (Item | undefined)[] {
    const all = itemsOf();
    // The question before a reset has Cancel.
    if (state.menu === 'none' || state.menu === 'reset') return all;
    const pages = Math.ceil(all.length / (KEYS - 1));
    page %= pages;
    const shown = Array.from({ length: KEYS - 1 }, (_, i) => all[page * (KEYS - 1) + i]);
    if (pages === 1) return [...shown, BACK];
    // No menu fills its last page.
    if (page === pages - 1) shown[KEYS - 2] = BACK;
    return [...shown, { label: 'More', text: () => `${page + 1} of ${pages}`, press: () => { page++; active = null; hide(); } }];
  }

  const hide = () => {
    const held = pop.contains(document.activeElement);
    pop.hidden = true;
    if (held) origin?.focus({ preventScroll: true });
    origin = null;
  };
  /** Show the choices of a softkey. Without a time limit the list stays until a choice or a press elsewhere. */
  const show = (index: number, limit = 0) => {
    clearTimeout(timer);
    const item = keys()[index];
    if (!isChoice(item) || item.names.length < 3) return hide();
    pop.replaceChildren(...item.names.map((name, i) => {
      const button = el('button', { type: 'button', role: 'menuitemradio', ariaChecked: String(i === item.index()), textContent: name, className: i === item.index() ? 'on' : '', tabIndex: -1 });
      button.addEventListener('click', () => { item.pick(i); hide(); changed(); refresh(); });
      return button;
    }));
    pop.classList.toggle('wide', item.names.length > 10);
    pop.hidden = false;
    pop.style.left = `${12 + Math.min((index * (SCREEN.w + 3)) / KEYS, SCREEN.w - pop.offsetWidth)}px`;
    if (limit) timer = window.setTimeout(hide, limit);
  };
  /** Let the arrow keys move through the open list. */
  const enter = () => {
    if (pop.hidden) return;
    if (document.activeElement instanceof HTMLElement && !pop.contains(document.activeElement)) origin ??= document.activeElement;
    pop.querySelector<HTMLElement>('.on')?.focus({ preventScroll: true });
  };
  pop.addEventListener('keydown', (event) => {
    // The browser then moves on from the softkey.
    if (event.key === 'Tab') { hide(); return; }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    const all = [...pop.querySelectorAll('button')];
    all[(all.findIndex((each) => each === document.activeElement) + step + all.length) % all.length]!.focus({ preventScroll: true });
    event.preventDefault();
  });

  const press = (index: number) => {
    if (state.menu === 'none') { open(closed); return; }
    const item = keys()[index];
    if (!item) return;
    if (isAction(item)) {
      // Back leaves an open list first.
      const listed = !pop.hidden;
      hide();
      if (!listed || item !== BACK) item.press();
    } else if (isChoice(item)) {
      // The first press opens a longer list, and the next ones step through it.
      const back = pop.contains(document.activeElement) ? origin : null;
      if (item.names.length < 3 || (active === index && !pop.hidden)) item.pick((item.index() + 1) % item.names.length);
      active = index;
      show(index);
      origin = back;
      enter();
    } else {
      active = index;
      hide();
      item.focus?.();
    }
    changed();
  };

  /** What Entry adjusts. It waits until a softkey is pressed, so a stray turn changes nothing. */
  const current = () => (active === null ? undefined : keys()[active]);
  const turn = (steps: number) => {
    if (state.menu === 'help') { topic = clamp(topic + Math.sign(steps), 0, HELP.length - 1); return; }
    const item = current();
    if (!item || isAction(item)) return;
    if (isChoice(item)) {
      const to = clamp(item.index() + Math.sign(steps), 0, item.names.length - 1);
      if (to !== item.index()) item.pick(to);
      // The value is already set, so this list closes by itself.
      show(active!, 4000);
    } else item.turn(item.slow ? Math.sign(steps) : steps);
    changed();
  };

  const labels = Array.from({ length: KEYS }, (_, i) => {
    const [arrow, name, value] = [el('span', { className: 'turn', innerHTML: TURN }), el('span'), el('b')];
    const label = el('button', { type: 'button', tabIndex: -1 }, arrow, name, value);
    label.addEventListener('click', () => { press(i); refresh(); });
    const soft = key('', () => press(i));
    $('soft-labels').append(label);
    $('soft-keys').append(soft);
    return { label, arrow, name, value, soft };
  });
  watch(() => {
    const items = keys();
    const none = state.menu === 'none';
    labels.forEach(({ label, arrow, name, value, soft }, i) => {
      const item = items[i];
      const on = isAction(item) ? item.on?.() : undefined;
      // A softkey without a value shows its name in the larger type.
      const text = item ? textOf(item) : '';
      label.className = item ? (active === i || on ? 'active' : '') : 'none';
      label.disabled = !item;
      arrow.hidden = !item || isAction(item);
      name.textContent = text && item ? item.label : '';
      value.textContent = text || (item?.label ?? '');
      soft.tabIndex = item || none ? 0 : -1;
      soft.ariaDisabled = String(!item && !none);
      soft.ariaPressed = on === undefined ? null : String(on);
      soft.ariaLabel = item ? `${menuName(state.menu)} ${item.label}${text && `, ${text}`}` : `Softkey ${i + 1}, ${none ? 'open the menu' : 'unused'}`;
    });
    $('soft-labels').hidden = none;
    $('notices').classList.toggle('low', none);
    $('help').hidden = state.menu !== 'help';
    [...$('help').children].forEach((each, i) => { (each as HTMLElement).hidden = i !== topic; });
    $('confirm').hidden = state.menu !== 'reset';
  });
  document.addEventListener('pointerdown', ({ target }) => {
    if (!(target instanceof Element && target.closest('#pop, #soft-keys, #soft-labels, #g-entry'))) hide();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const elsewhere = event.target instanceof Element && event.target.closest('#tp-menu, #probe-panel');
      if (pop.hidden && !elsewhere && (state.menu === 'help' || state.menu === 'reset')) { open('utility'); refresh(); }
      hide();
    }
    // The number keys press the softkeys, except while a field takes numbers.
    const { target } = event;
    if (event.ctrlKey || event.metaKey || event.altKey || (target instanceof Element && target.matches('input, select, textarea'))) return;
    if (/^[1-6]$/.test(event.key) && !event.repeat) { press(Number(event.key) - 1); refresh(); }
  });

  const slow = () => { if (state.menu === 'help') return true; const item = current(); return isChoice(item) || Boolean(item && 'slow' in item && item.slow); };
  $('g-entry').querySelector('h2')!.append(el('span', { className: 'turn', innerHTML: TURN }));
  $('g-entry').append(knob({
    name: 'Entry', size: 36, hint: 'Push Select', color: 'light-dark(#4b535d, #e3e8ee)', quick: true, list: slow, turn,
    push: () => {
      hide();
      const item = current();
      if (item && 'push' in item) { item.push?.(); changed(); }
    },
    text: () => { if (state.menu === 'help') return `Help, ${HELP[topic]}`; const item = current(); return item ? `${item.label}, ${textOf(item)}` : 'No softkey pressed'; },
  }));

  function open(menu: Menu): void {
    // A new readout starts with the channel that was pressed last.
    if (typeof menu === 'number' && menu !== next.source) Object.assign(next, { source: menu, to: menu ? 0 : 1 });
    Object.assign(state, { menu });
    active = null;
    page = 0;
    hide();
  }
  return { open, toggleMath };
}
