import { clamp, si } from '../number';
import { SHORTEST_HOLDOFF } from '../scope/settings';
import { $, el, key, refresh, watch } from './dom';
import { knob } from './knob';
import { limitLevel } from './level';
import { SOURCES } from './screen';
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
}
type Item = Choice | Dial;

const isChoice = (item: Item | undefined): item is Choice => item !== undefined && 'names' in item;
const textOf = (item: Item) => (isChoice(item) ? item.names[item.index()]! : item.text());

/** A choice that sets one property. */
function field<T extends object, K extends keyof T>(label: string, object: T, name: K, options: readonly T[K][], names: readonly string[] = options.map(String)): Choice {
  return { label, names, index: () => options.indexOf(object[name]), pick: (i) => { object[name] = options[i]!; } };
}
const OFF_ON = ['Off', 'On'];
const RATIOS = ['1x', '10x'];

function itemsOf({ settings, menu }: PanelState): Item[] {
  const { trigger, channels } = settings;
  if (menu !== 'trigger') {
    const channel = channels[menu]!;
    return [
      field('Coupling', channel, 'coupling', ['DC', 'AC']),
      field('20 MHz limit', channel, 'limit', [false, true], OFF_ON),
      field('Invert', channel, 'invert', [false, true], OFF_ON),
      field('Probe', channel, 'ratio', [1, 10], RATIOS),
    ];
  }
  const source = field('Source', trigger, 'source', [0, 1, 2, 3, 4, 5], SOURCES);
  return [
    { ...source, pick: (i) => { source.pick(i); limitLevel(settings); } },
    field('Slope', trigger, 'slope', ['Rising', 'Falling', 'Either']),
    field('Coupling', trigger, 'coupling', ['DC', 'LF reject', 'HF reject']),
    {
      label: 'Holdoff',
      text: () => si(trigger.holdoff, 's'),
      turn: (n) => { trigger.holdoff = clamp(Number((trigger.holdoff * 1.1 ** n).toPrecision(3)), SHORTEST_HOLDOFF, 1); },
    },
    ...(trigger.source === 4 ? [field('EXT probe', trigger, 'ext', [1, 10], RATIOS)] : []),
  ];
}

/** Build the softkeys and the Entry knob. The result opens a menu. */
export function buildMenus(state: PanelState, changed: () => void): (menu: Menu) => void {
  const pop = $('pop');
  /** The softkey that Entry adjusts. */
  let active: number | null = null;
  let timer = 0;

  const hide = () => { pop.hidden = true; };
  /** Show the choices of a softkey. Without a time limit the list stays until a choice or a press elsewhere. */
  const show = (index: number, limit = 0) => {
    clearTimeout(timer);
    const item = itemsOf(state)[index];
    if (!isChoice(item) || item.names.length < 3) return hide();
    pop.replaceChildren(...item.names.map((name, i) => {
      const button = el('button', { type: 'button', textContent: name, className: i === item.index() ? 'on' : '', tabIndex: -1 });
      button.addEventListener('click', () => { item.pick(i); hide(); changed(); refresh(); });
      return button;
    }));
    pop.hidden = false;
    pop.style.left = `${Math.min(12 + index * 83.8, 512 - pop.offsetWidth)}px`;
    if (limit) timer = window.setTimeout(hide, limit);
  };

  const press = (index: number) => {
    const item = itemsOf(state)[index];
    if (!item) return;
    if (isChoice(item)) {
      // The first press opens a longer list, and the next ones step through it.
      if (item.names.length < 3 || (active === index && !pop.hidden)) { item.pick((item.index() + 1) % item.names.length); changed(); }
      active = index;
      show(index);
    } else {
      active = index;
      hide();
    }
  };

  const turn = (steps: number) => {
    active ??= 0;
    const item = itemsOf(state)[active];
    if (!item) return;
    if (isChoice(item)) {
      item.pick(clamp(item.index() + Math.sign(steps), 0, item.names.length - 1));
      // The value is already set, so this list closes by itself.
      show(active, 4000);
    } else item.turn(steps);
    changed();
  };

  const labels = Array.from({ length: 6 }, (_, i) => {
    const [name, value] = [el('span'), el('b')];
    const label = el('button', { type: 'button', tabIndex: -1 }, name, value);
    label.addEventListener('click', () => { press(i); refresh(); });
    const soft = key('', () => press(i));
    $('soft-labels').append(label);
    $('soft-keys').append(soft);
    return { label, name, value, soft };
  });
  watch(() => {
    const items = itemsOf(state);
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

  const current = () => itemsOf(state)[active ?? 0];
  $('g-entry').append(knob({
    name: 'Entry', size: 46, color: '#7fb0ff', quick: true, list: () => isChoice(current()), turn, push: hide,
    text: () => { const item = current(); return item ? `${item.label}, ${textOf(item)}` : ''; },
  }));

  return (menu) => { state.menu = menu; active = null; hide(); };
}
