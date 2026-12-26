import { clamp } from '../number';
import { el, refresh, watch } from './dom';

/** Printed symbols for the two directions of a knob. */
const MARKS = {
  volts: ['M1 8c1.500-4 3-4 4.300 0s2.800 4 4.300 0 2.800-4 4 0', 'M2 7c2-8 4-8 5.500 0s3.500 6 5.500-1'],
  time: ['M1 6c1-5 2-5 3 0s2 5 3 0 2-5 3 0 2 5 3 0', 'M1 7c4-8 6-6 7 0s3 6 6 0'],
  height: ['M4 3l4 5 4-5', 'M4 8l4-5 4 5'],
  side: ['M10 2L4 6l6 4', 'M5 2l6 4-6 4'],
};

export interface KnobOptions {
  name: string;
  size: number;
  color?: string;
  caption?: string;
  /** What a push does, printed below the knob. */
  hint?: string;
  marks?: keyof typeof MARKS;
  /** Drag distance for one step. */
  travel?: number;
  /** A knob for small steps, which speeds up when turned quickly. */
  quick?: boolean;
  /** Whether the knob steps through a list now, which needs a longer turn for each step. */
  list?: () => boolean;
  turn: (steps: number) => void;
  push?: () => void;
  text: () => string;
  /** Where the knob points, in degrees. Without it the knob turns forever. */
  angle?: () => number;
  /** Whether the knob is set to fine steps. */
  fine?: () => boolean;
}

const degrees = (x: number, y: number): number => (Math.atan2(y, x) * 180) / Math.PI;
/** The short way around from one direction to another, from -180 to 180. */
const around = (angle: number): number => ((((angle + 180) % 360) + 360) % 360) - 180;

interface Grip {
  x: number; y: number; cx: number; cy: number;
  done: number; moved: boolean;
  angle: number | null; sweep: number;
  from: { x: number; y: number }; heading: number | null; bend: number; circular: boolean;
}

/** Scale of the page, so drag distances match what is on the screen. */
let scale = 1;
export const setKnobScale = (value: number): void => { scale = value; };

/** Clockwise is up, right, around to the right, scroll up and arrow up. A press without a turn is a push. */
export function knob({ name, size, color, caption, hint, marks, travel = 16, quick = false, list, turn, push, text, angle, fine }: KnobOptions): HTMLElement {
  const cap = el('i');
  const dial = el('div', { className: 'knob', tabIndex: 0, title: name, role: 'spinbutton', 'aria-label': name, style: `width:${size}px;height:${size}px;${color ? `--ring:${color}` : ''}` }, cap);
  /** Degrees and drag distance for one step. */
  const pace = () => (fine?.() ? { notch: 9, reach: 5 } : list ? (list() ? { notch: 24, reach: 14 } : { notch: 9, reach: 2 }) : { notch: quick ? 9 : 20, reach: travel });
  let turned = 0;
  let last = 0;
  /** The wheel and keys speed up when used quickly. A drag always moves by distance. */
  const step = (direction: number, dragged = false) => {
    const time = performance.now();
    const gap = time - last;
    last = time;
    turn(direction * ((quick || fine?.()) && !dragged ? (gap < 45 ? 4 : gap < 110 ? 2 : 1) : 1));
    turned += direction * pace().notch;
    if (!angle) cap.style.transform = `rotate(${turned}deg)`;
    refresh();
  };
  const press = () => { push?.(); refresh(); };

  let grip: Grip | null = null;
  dial.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const box = dial.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    grip = { x, y, cx: box.x + box.width / 2, cy: box.y + box.height / 2, done: 0, moved: false, angle: null, sweep: 0, from: { x, y }, heading: null, bend: 0, circular: false };
    dial.setPointerCapture(event.pointerId);
  });
  dial.addEventListener('pointermove', (event) => {
    if (!grip) return;
    if (!event.buttons) { grip = null; return; }
    const { clientX: x, clientY: y } = event;
    if (Math.hypot(x - grip.x, y - grip.y) > 4 * scale) grip.moved = true;
    // How far the pointer has gone around the knob.
    if (Math.hypot(x - grip.cx, y - grip.cy) > size * 0.3 * scale) {
      const now = degrees(x - grip.cx, y - grip.cy);
      if (grip.angle !== null) grip.sweep += around(now - grip.angle);
      grip.angle = now;
    } else grip.angle = null;
    // How far the path has curved. A straight stroke stays near 0, and a reversal starts over.
    if (Math.hypot(x - grip.from.x, y - grip.from.y) >= 8 * scale) {
      const heading = degrees(x - grip.from.x, y - grip.from.y);
      const curve = grip.heading === null ? 0 : around(heading - grip.heading);
      grip.bend = Math.abs(curve) > 100 ? 0 : grip.bend + curve;
      grip.heading = heading;
      grip.from = { x, y };
    }
    if (Math.abs(grip.bend) > 60 && Math.abs(grip.sweep) > 45 && Math.sign(grip.bend) === Math.sign(grip.sweep)) grip.circular = true;
    const way = (x - grip.x - (y - grip.y)) / scale;
    const { notch, reach } = pace();
    const goal = grip.circular ? grip.sweep / notch : way / reach;
    while (Math.abs(goal - grip.done) >= 1) {
      const direction = Math.sign(goal - grip.done);
      grip.done += direction;
      step(direction, true);
    }
  });
  dial.addEventListener('pointerup', () => { if (grip && !grip.moved) press(); grip = null; });
  for (const type of ['pointercancel', 'lostpointercapture']) dial.addEventListener(type, () => { grip = null; });

  let rolled = 0;
  let rolledAt = 0;
  dial.addEventListener('wheel', (event) => {
    event.preventDefault();
    const amount = -event.deltaY * (event.deltaMode === 1 ? 33 : 1);
    if (event.timeStamp - rolledAt > 250 || Math.sign(amount) !== Math.sign(rolled)) rolled = 0;
    rolledAt = event.timeStamp;
    rolled += clamp(amount, -50, 50);
    if (Math.abs(rolled) >= 50) { step(Math.sign(rolled)); rolled = 0; }
  }, { passive: false });
  dial.addEventListener('keydown', (event) => {
    const direction = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
    if (direction) step(direction);
    else if (event.key === 'Enter' || event.key === ' ') press();
    else return;
    event.preventDefault();
  });
  watch(() => {
    dial.setAttribute('aria-valuetext', text());
    if (angle) cap.style.transform = `rotate(${angle()}deg)`;
    if (fine) dial.classList.toggle('fine', fine());
  });
  if (!marks && caption === undefined) return dial;
  const holder = el('div', { className: 'marked' }, dial);
  if (marks) holder.insertAdjacentHTML('beforeend', MARKS[marks].map((d) => `<svg viewBox="0 0 15 12"><path d="${d}"/></svg>`).join(''));
  return el('div', { className: 'knob-box' }, holder, ...(caption ? [caption] : []), ...(hint ? [el('small', { className: 'hint', ariaHidden: 'true' }, hint)] : []));
}
