import type { Bench } from '../bench/bench';
import { clamp } from '../number';
import { $, el, refresh, watch } from './dom';
import { knob } from './knob';
import { COLORS } from './screen';

export const PROBE_NAMES = ['Probe 1', 'Probe 2', 'Probe 3', 'Probe 4', 'EXT probe'];
/** Each probe hangs below its input. */
export const columnX = (i: number): number => 598 + 88 * i;
/** How far the compensation screw turns either way. */
const MOST_TRIM = 0.4;
/** Where the slot of a screw points, in degrees. The right place differs from probe to probe. */
const slot = ({ probes }: Bench, i: number): number => 40 + 67 * i + probes[i]!.trim * 900;

const LEAD = '<svg viewBox="0 0 18 14"><path d="M2 3c5 0 3 8 8 8s3-6 6-6"/></svg>';
const SPRING = '<svg viewBox="0 0 18 14"><path d="M1 7h3l1.500-4 2.500 8 2.500-8 2.500 8 1.500-4h3"/></svg>';

interface Actions {
  changed: () => void;
  setSpring: (index: number, spring: boolean) => void;
  /** Height of the page in its current layout. */
  height: () => number;
  closeList: () => void;
}

/** The switch, screw and ground of every probe. They are small, so a touch opens a larger copy. */
export function buildTags(bench: Bench, { changed, setSpring, height, closeList }: Actions): void {
  const setTen = (i: number, ten: boolean) => { bench.probes[i]!.ten = ten; changed(); refresh(); };
  const screw = (which: () => number, size: number, name: string) => {
    const made = knob({
      name, size, travel: 3, quick: true, angle: () => slot(bench, which()),
      text: () => { const angle = Math.round(slot(bench, which())); return `${Math.abs(angle)} degrees ${angle < 0 ? 'counterclockwise' : 'clockwise'}`; },
      turn: (n) => {
        const probe = bench.probes[which()]!;
        probe.trim = clamp(Math.round((probe.trim + n * 0.01) * 100) / 100, -MOST_TRIM, MOST_TRIM);
        changed();
      },
    });
    made.classList.add('screw');
    return made;
  };

  // Larger copy
  const panel = $('probe-panel');
  let shown = 0;
  const pair = (name: string, get: () => boolean, set: (value: boolean) => void, options: [off: string, on: string]) => el('div', { className: 'pair', role: 'group', ariaLabel: name }, name, ...options.map((label, i) => {
    const button = el('button', { type: 'button', textContent: label, onclick: () => set(i === 1) });
    watch(() => { button.ariaPressed = String(get() === (i === 1)); });
    return button;
  }));
  const heading = el('h3');
  panel.append(heading,
    pair('Switch', () => bench.probes[shown]!.ten, (value) => setTen(shown, value), ['1x', '10x']),
    pair('Ground', () => bench.probes[shown]!.spring, (value) => setSpring(shown, value), ['Lead', 'Spring']),
    el('div', { className: 'pair' }, 'Compensation', screw(() => shown, 44, 'Compensation screw')));
  panel.addEventListener('keydown', (event) => { if (event.key === 'Escape') panel.hidden = true; });
  watch(() => { heading.textContent = panel.ariaLabel = PROBE_NAMES[shown]!; });
  function open(i: number): void {
    shown = i;
    refresh();
    closeList();
    panel.hidden = false;
    Object.assign(panel.style, {
      left: `${clamp(columnX(i) - panel.offsetWidth / 2, 6, 1002 - panel.offsetWidth)}px`,
      top: `${Math.min(502, height() - 4 - panel.offsetHeight)}px`,
    });
  }

  bench.probes.forEach((_, i) => {
    const probe = () => bench.probes[i]!;
    const ratio = el('button', { type: 'button', onclick: () => setTen(i, !probe().ten) });
    const lead = el('button', { type: 'button', onclick: () => setSpring(i, !probe().spring) });
    watch(() => {
      ratio.textContent = probe().ten ? '10x' : '1x';
      ratio.title = ratio.ariaLabel = `${PROBE_NAMES[i]} switch, ${ratio.textContent}`;
      lead.innerHTML = probe().spring ? SPRING : LEAD;
      lead.title = lead.ariaLabel = `${PROBE_NAMES[i]} ground, ${probe().spring ? 'short spring' : 'long lead'}`;
    });
    const tag = el('div', { className: 'tag', style: `left:${columnX(i) - 42 - 435}px;--ring:${COLORS[i]}` }, ratio, screw(() => i, 18, `${PROBE_NAMES[i]} compensation screw`), lead);
    let touched = false;
    tag.addEventListener('pointerdown', (event) => { touched = event.pointerType === 'touch'; if (touched) event.stopPropagation(); }, true);
    tag.addEventListener('click', (event) => { if (touched) { event.stopPropagation(); open(i); touched = false; } }, true);
    $('tags').append(tag);
  });
}
