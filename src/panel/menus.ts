import { clamp, reading, si, step125 } from '../number';
import { MEASURES, isPaired } from '../scope/measure';
import type { MeasureType } from '../scope/measure';
import { SHORTEST_HOLDOFF } from '../scope/settings';
import { cursorAxes, fetchCursor, mathUnit, placeCursors } from './cursors';
import { $, el, key, refresh, toast, watch } from './dom';
import { knob } from './knob';
import { limitLevel } from './level';
import { SOURCES, shownVolts } from './screen';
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
  text: () => string;
  press: () => void;
}
type Item = Choice | Dial | Action;

const isChoice = (item: Item | undefined): item is Choice => item !== undefined && 'names' in item;
const isAction = (item: Item | undefined): item is Action => item !== undefined && 'press' in item;
const textOf = (item: Item) => (isChoice(item) ? item.names[item.index()]! : item.text());

/** A choice that sets one property. */
function field<T extends object, K extends keyof T>(label: string, object: T, name: K, options: readonly T[K][], names: readonly string[] = options.map(String)): Choice {
  return { label, names, index: () => options.indexOf(object[name]), pick: (i) => { object[name] = options[i]!; } };
}
/** The same choice with something to do after it. */
const then = (choice: Choice, act: () => void): Choice => ({ ...choice, pick: (i) => { choice.pick(i); act(); } });

const OFF_ON = ['Off', 'On'];
const RATIOS = ['1x', '10x'];
const CHANNELS = SOURCES.slice(0, 4);
const MOST_READINGS = 4;
const MATH_LIMITS = [1e-3, 1e3] as const;

/** Softkeys in one page of a menu. A longer menu keeps the last one for its next page. */
const KEYS = 6;

/** Build the softkeys and the Entry knob. The result opens a menu. */
export function buildMenus(state: PanelState, changed: () => void): (menu: Menu) => void {
  const pop = $('pop');
  /** The softkey that Entry adjusts. */
  let active: number | null = null;
  let page = 0;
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

  function itemsOf(): Item[] {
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
      case 'trigger': return [
        then(field('Source', trigger, 'source', [0, 1, 2, 3, 4, 5], SOURCES), () => limitLevel(settings)),
        field('Slope', trigger, 'slope', ['Rising', 'Falling', 'Either']),
        field('Coupling', trigger, 'coupling', ['DC', 'LF reject', 'HF reject']),
        {
          label: 'Holdoff',
          text: () => si(trigger.holdoff, 's'),
          turn: (n) => { trigger.holdoff = clamp(Number((trigger.holdoff * 1.1 ** n).toPrecision(3)), SHORTEST_HOLDOFF, 1); },
        },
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
          text: () => { const { unit, factor } = cursorAxes(settings)[axis]; return cursors.on ? reading(cursors[axis][i] * factor, unit) : '---'; },
          turn: (n) => { if (cursors.on) cursors[axis][i] += n * cursorAxes(settings)[axis].step; else toast('Turn Cursors on first'); },
          focus: () => fetchCursor(settings, axis, i),
          // Entry steps through the four cursors.
          push: () => { active = active === 5 ? 2 : active! + 1; const item = itemsOf()[active]; if (item && 'focus' in item) item.focus?.(); },
        });
        return [
          then(field('Cursors', cursors, 'on', [false, true], OFF_ON), () => { if (cursors.on) placeCursors(settings, true); }),
          then(field('Source', cursors, 'source', [0, 1, 2, 3, 4], [...CHANNELS, 'Math']), () => placeCursors(settings, false)),
          cursor('x', 0), cursor('x', 1), cursor('y', 0), cursor('y', 1),
        ];
      }
      case 'math': return [
        then(field('Function', math, 'op', ['Off', 'A + B', 'A − B', 'A × B']), () => {
          const [a, b] = [shownVolts(settings, math.a), shownVolts(settings, math.b)];
          Object.assign(math, { pos: 0, scale: clamp(math.op === 'A × B' ? a * b : a, ...MATH_LIMITS) });
          if (cursors.source === 4) placeCursors(settings, false);
        }),
        field('Source A', math, 'a', [0, 1, 2, 3], CHANNELS),
        field('Source B', math, 'b', [0, 1, 2, 3], CHANNELS),
        { label: 'Scale', slow: true, text: () => `${si(math.scale, mathUnit(settings))}/`, turn: (n) => { math.scale = clamp(step125(math.scale, -n), ...MATH_LIMITS); } },
        { label: 'Position', text: () => `${math.pos.toFixed(1).replace('-', '−')} div`, turn: (n) => { math.pos = clamp(Math.round((math.pos + n * 0.1) * 10) / 10, -8, 8); } },
      ];
      case 'acquire': return [
        field('Mode', acquire, 'mode', ['Sample', 'Peak detect', 'Average']),
        field('Averages', acquire, 'count', [4, 16, 64, 256]),
        field('Memory', settings, 'memory', [1e4, 1e5], ['10k', '100k']),
      ];
      case 'display': return [
        { label: 'Trace', text: () => `${display.trace}%`, turn: (n) => { display.trace = clamp(display.trace + 5 * n, 10, 100); } },
        { label: 'Grid', text: () => `${display.grid}%`, turn: (n) => { display.grid = clamp(display.grid + 5 * n, 0, 100); } },
      ];
    }
  }
  /** The softkeys on show. */
  function keys(): (Item | undefined)[] {
    const all = itemsOf();
    if (all.length <= KEYS) return all;
    const pages = Math.ceil(all.length / (KEYS - 1));
    page %= pages;
    const shown = Array.from({ length: KEYS - 1 }, (_, i) => all[page * (KEYS - 1) + i]);
    return [...shown, { label: 'More', text: () => `${page + 1} of ${pages}`, press: () => { page++; active = null; hide(); } }];
  }

  const hide = () => { pop.hidden = true; };
  /** Show the choices of a softkey. Without a time limit the list stays until a choice or a press elsewhere. */
  const show = (index: number, limit = 0) => {
    clearTimeout(timer);
    const item = keys()[index];
    if (!isChoice(item) || item.names.length < 3) return hide();
    pop.replaceChildren(...item.names.map((name, i) => {
      const button = el('button', { type: 'button', textContent: name, className: i === item.index() ? 'on' : '', tabIndex: -1 });
      button.addEventListener('click', () => { item.pick(i); hide(); changed(); refresh(); });
      return button;
    }));
    pop.classList.toggle('wide', item.names.length > 10);
    pop.hidden = false;
    pop.style.left = `${Math.min(12 + index * 83.8, 512 - pop.offsetWidth)}px`;
    if (limit) timer = window.setTimeout(hide, limit);
  };

  const press = (index: number) => {
    const item = keys()[index];
    if (!item) return;
    if (isAction(item)) {
      hide();
      item.press();
    } else if (isChoice(item)) {
      // The first press opens a longer list, and the next ones step through it.
      if (item.names.length < 3 || (active === index && !pop.hidden)) item.pick((item.index() + 1) % item.names.length);
      active = index;
      show(index);
    } else {
      active = index;
      hide();
      item.focus?.();
    }
    changed();
  };

  /** Entry starts with the first softkey that it can turn. */
  const current = () => {
    const items = keys();
    active ??= items.findIndex((item) => item && !isAction(item));
    return items[active];
  };
  const turn = (steps: number) => {
    const item = current();
    if (!item || isAction(item)) return;
    if (isChoice(item)) {
      item.pick(clamp(item.index() + Math.sign(steps), 0, item.names.length - 1));
      // The value is already set, so this list closes by itself.
      show(active!, 4000);
    } else item.turn(item.slow ? Math.sign(steps) : steps);
    changed();
  };

  const labels = Array.from({ length: KEYS }, (_, i) => {
    const [name, value] = [el('span'), el('b')];
    const label = el('button', { type: 'button', tabIndex: -1 }, name, value);
    label.addEventListener('click', () => { press(i); refresh(); });
    const soft = key('', () => press(i));
    $('soft-labels').append(label);
    $('soft-keys').append(soft);
    return { label, name, value, soft };
  });
  watch(() => {
    const items = keys();
    labels.forEach(({ label, name, value, soft }, i) => {
      const item = items[i];
      label.className = item ? (active === i ? 'active' : '') : 'none';
      label.disabled = !item;
      name.textContent = item?.label ?? '';
      value.textContent = item ? textOf(item) : '';
      soft.ariaLabel = item ? `${menuName(state.menu)} ${item.label}, ${textOf(item)}` : `Softkey ${i + 1}, unused`;
    });
  });
  document.addEventListener('pointerdown', ({ target }) => {
    if (!(target instanceof Element && target.closest('#pop, #soft-keys, #soft-labels, #g-entry'))) hide();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hide(); });

  const slow = () => { const item = keys()[active ?? 0]; return isChoice(item) || Boolean(item && 'slow' in item && item.slow); };
  $('g-entry').append(knob({
    name: 'Entry', size: 46, color: '#7fb0ff', quick: true, list: slow, turn,
    push: () => {
      hide();
      const item = active === null ? undefined : keys()[active];
      if (item && 'push' in item) { item.push?.(); changed(); }
    },
    text: () => { const item = keys()[active ?? 0]; return item ? `${item.label}, ${textOf(item)}` : ''; },
  }));

  return (menu) => { state.menu = menu; active = null; page = 0; hide(); };
}
