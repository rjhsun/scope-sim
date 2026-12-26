// Front panel, softkey menus and screen.
'use strict';

const $ = (id) => document.getElementById(id);
const COLORS = ['#ffd83d', '#55e070', '#55aeff', '#ff76ad', '#c5cbd4'];
const MATH_COLOR = '#c9a2ff';
let stageScale = 1;

function el(tag, props = {}, ...children) {
  const made = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) made.addEventListener(key.slice(2), value);
    else if (key in made && key !== 'style') made[key] = value;
    else made.setAttribute(key, value);
  }
  made.append(...children);
  return made;
}

// ---------------------------------------------------------------- Knobs

/** Printed symbols for the two directions of a knob. */
const MARKS = {
  volts: ['M1 8c1.500-4 3-4 4.300 0s2.800 4 4.300 0 2.800-4 4 0', 'M2 7c2-8 4-8 5.500 0s3.500 6 5.500-1'],
  time: ['M1 6c1-5 2-5 3 0s2 5 3 0 2-5 3 0 2 5 3 0', 'M1 7c4-8 6-6 7 0s3 6 6 0'],
  height: ['M4 3l4 5 4-5', 'M4 8l4-5 4 5'],
  side: ['M10 2L4 6l6 4', 'M5 2l6 4-6 4'],
};

const degrees = (x, y) => (Math.atan2(y, x) * 180) / Math.PI;
/** The short way around from one direction to another, from -180 to 180. */
const wrap = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;

/**
 * Clockwise is up, right, around to the right, scroll up and arrow up. A press without a turn is a push.
 * Travel is the drag distance per step, and detent is the angle per step.
 */
function knob({ name, size, color, caption, marks, travel = 16, detent, quick = false, screw = false, turn, push, text }) {
  const cap = el('i');
  const dial = el('div', { className: `knob${screw ? ' screw' : ''}`, tabIndex: 0, title: name, style: `width:${size}px;height:${size}px;${color ? `--ring:${color}` : ''}` }, cap);
  dial.setAttribute('role', 'spinbutton');
  dial.setAttribute('aria-label', name);
  const notch = quick ? 9 : 20;
  let angle = 0; let last = 0;
  /** The wheel and keys speed up when used quickly. A drag always moves by distance. */
  const step = (direction, dragged = false) => {
    const time = performance.now();
    const gap = time - last;
    last = time;
    const count = quick && !dragged ? (gap < 45 ? 4 : gap < 110 ? 2 : 1) : 1;
    turn(direction * count);
    angle += direction * notch;
    cap.style.transform = `rotate(${angle}deg)`;
    refresh();
  };
  const press = () => { push?.(); refresh(); };

  let grip = null;
  dial.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const box = dial.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    grip = { x, y, cx: box.x + box.width / 2, cy: box.y + box.height / 2, done: 0, moved: false, angle: null, sweep: 0, from: { x, y }, heading: null, bend: 0, around: false };
    dial.setPointerCapture(event.pointerId);
  });
  dial.addEventListener('pointermove', (event) => {
    if (!grip) return;
    if (!event.buttons) { grip = null; return; }
    const { clientX: x, clientY: y } = event;
    if (Math.hypot(x - grip.x, y - grip.y) > 4 * stageScale) grip.moved = true;
    // How far the pointer has gone around the knob.
    if (Math.hypot(x - grip.cx, y - grip.cy) > size * 0.3 * stageScale) {
      const now = degrees(x - grip.cx, y - grip.cy);
      if (grip.angle !== null) grip.sweep += wrap(now - grip.angle);
      grip.angle = now;
    } else grip.angle = null;
    // How far the path has curved. A straight stroke stays near 0, and a reversal starts over.
    if (Math.hypot(x - grip.from.x, y - grip.from.y) >= 8 * stageScale) {
      const heading = degrees(x - grip.from.x, y - grip.from.y);
      const curve = grip.heading === null ? 0 : wrap(heading - grip.heading);
      grip.bend = Math.abs(curve) > 100 ? 0 : grip.bend + curve;
      grip.heading = heading; grip.from = { x, y };
    }
    if (Math.abs(grip.bend) > 60 && Math.abs(grip.sweep) > 45 && Math.sign(grip.bend) === Math.sign(grip.sweep)) grip.around = true;
    const way = (x - grip.x - (y - grip.y)) / stageScale;
    const goal = grip.around ? grip.sweep / (detent?.() ?? notch) : way / (typeof travel === 'function' ? travel() : travel);
    while (Math.abs(goal - grip.done) >= 1) {
      const direction = Math.sign(goal - grip.done);
      grip.done += direction;
      step(direction, true);
    }
  });
  dial.addEventListener('pointerup', () => { if (grip && !grip.moved) press(); grip = null; });
  for (const type of ['pointercancel', 'lostpointercapture']) dial.addEventListener(type, () => { grip = null; });

  let rolled = 0; let rolledAt = 0;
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
  if (text) watchers.push(() => dial.setAttribute('aria-valuetext', text()));
  dial.fine = (on) => dial.classList.toggle('fine', on);
  if (!marks && caption === undefined) return dial;
  const holder = el('div', { className: 'marked' }, dial);
  if (marks) holder.insertAdjacentHTML('beforeend', MARKS[marks].map((d) => `<svg viewBox="0 0 15 12"><path d="${d}"/></svg>`).join(''));
  return Object.assign(el('div', { className: 'knob-box' }, holder, ...(caption ? [caption] : [])), { dial });
}

/** Run after every change to bring labels and lamps up to date. */
const watchers = [];
function refresh() { for (const watch of watchers) watch(); checkUndo(); }

function key(label, press, props = {}) {
  return el('button', { type: 'button', className: 'key', textContent: label, onclick: () => { press(); refresh(); }, ...props });
}

// ---------------------------------------------------------------- Settings

const defaults = () => ({
  ch: [0, 1, 2, 3].map((i) => ({ on: i === 0, scale: 1, fine: false, pos: 0, coupling: 'DC', limit: false, invert: false, ratio: 1 })),
  tdiv: 1e-4, tfine: false, delay: 0,
  run: true, single: false,
  trig: { type: 'Edge', source: 0, slope: 'Rising', polarity: 'Positive', when: 'Shorter', width: 1e-7, level: 0, mode: 'Auto', coupling: 'DC', holdoff: 6e-8, ext: 1 },
  meas: { source: 0, type: 'Frequency', to: 1, list: [] },
  cur: { on: false, source: 0, x: [-2.5e-4, 2.5e-4], y: [-2, 2] },
  math: { op: 'Off', a: 0, b: 1, scale: 1, pos: 0, span: 0, center: 0, db: 10, ref: 20, window: 'Hann' },
  acq: { mode: 'Sample', count: 16, depth: '100k' },
  disp: { trace: 80, grid: 35 },
});
let S = defaults();
let menu = 'ch0';
let page = 0;
let entryKey = null;
let selected = 0;

const volts = (i) => S.ch[i].scale * S.ch[i].ratio;
const channelNames = ['CH1', 'CH2', 'CH3', 'CH4'];
const sourceNames = [...channelNames, 'EXT', 'Line'];
const triggerVolts = () => (S.trig.source < 4 ? volts(S.trig.source) : 1);

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').hidden = true; levelShown = false; }, 1500);
}
let levelShown = false;

function pressChannel(i) {
  const channel = S.ch[i];
  if (channel.on && menu === `ch${i}`) channel.on = false;
  else channel.on = true;
  selected = i;
  openMenu(`ch${i}`);
}
function openMenu(name) { menu = name; page = 0; entryKey = null; hidePop(); }

/**
 * Run an action that changes many settings at once, then offer to undo it.
 * Undo covers the bench only when the action does.
 */
function withUndo(message, action, bench = false) {
  const saved = { S: structuredClone(S), menu, selected, capture, bench: bench && benchState() };
  if (action() === false) return;
  $('undo').querySelector('span').textContent = message;
  $('undo').hidden = false;
  withUndo.watch = () => JSON.stringify(bench ? [S, benchState()] : S);
  withUndo.after = withUndo.watch();
  clearTimeout(withUndo.timer);
  withUndo.timer = setTimeout(() => { $('undo').hidden = true; }, 8000);
  $('undo').querySelector('button').onclick = () => {
    ({ S, selected, capture } = saved);
    openMenu(saved.menu);
    if (bench) restoreBench(saved.bench);
    $('undo').hidden = true;
    refresh();
  };
}
/** Withdraw the offer once it would throw away newer changes. */
function checkUndo() {
  if (!$('undo').hidden && withUndo.watch() !== withUndo.after) $('undo').hidden = true;
}

/** The trigger level stays within 6 divisions of the center, or within the EXT range. */
function levelRange() {
  const { source, ext } = S.trig;
  if (source > 3) return [-8 * ext, 8 * ext];
  return [(-6 - S.ch[source].pos) * volts(source), (6 - S.ch[source].pos) * volts(source)];
}

function setLevel(value) {
  if (S.trig.source === 5) { toast('Line has no trigger level'); return; }
  S.trig.level = clamp(value, ...levelRange());
  // Only a channel shares its volts with the grid, so EXT gets a readout without a line.
  levelShown = S.trig.source < 4;
  toast(`${S.trig.source === 4 ? 'EXT trigger' : 'Trigger'} level ${si(S.trig.level, 'V')}`);
}

// ---------------------------------------------------------------- Menus

const choice = (label, get, set, options, names = options) => ({
  label, options, names,
  text: () => String(names[options.indexOf(get())]),
  index: () => options.indexOf(get()),
  pick: (i) => set(options[i]),
  turn(count) { this.pick(clamp(this.index() + count, 0, options.length - 1)); },
});
/** A slow setting takes one step per detent of Entry. Push runs when Entry is pushed, and focus when the softkey is pressed. */
const number = (label, text, turn, extra = {}) => ({ label, text, turn, ...extra });
const action = (label, text, press) => ({ label, text: () => text, press });
const onOff = (label, object, name) => choice(label, () => object()[name], (v) => { object()[name] = v; }, [false, true], ['Off', 'On']);
const field = (label, object, name, options, names) => choice(label, () => object()[name], (v) => { object()[name] = v; }, options, names);
const grow = (value, count) => Number((value * 1.1 ** count).toPrecision(3));

const channelMenu = (i) => {
  const ch = () => S.ch[i];
  return [
    field('Coupling', ch, 'coupling', ['DC', 'AC']),
    onOff('20 MHz limit', ch, 'limit'),
    onOff('Invert', ch, 'invert'),
    field('Probe', ch, 'ratio', [1, 10], ['1x', '10x']),
  ];
};
const MEASURES = {
  'Peak to peak': 'V', Maximum: 'V', Minimum: 'V', Amplitude: 'V', Top: 'V', Base: 'V', Mean: 'V', 'DC RMS': 'V', 'AC RMS': 'V', Overshoot: '%',
  Frequency: 'Hz', Period: 's', '+ Width': 's', '− Width': 's', 'Duty cycle': '%', 'Rise time': 's', 'Fall time': 's', Delay: 's', Phase: '°',
};
/** These compare two channels. Both are positive when the second channel comes later. */
const PAIRED = ['Delay', 'Phase'];
const SHORT = { 'Peak to peak': 'Pk‑Pk', Maximum: 'Max', Minimum: 'Min', Amplitude: 'Ampl', 'DC RMS': 'RMS', 'AC RMS': 'AC RMS', Overshoot: 'Over', Frequency: 'Freq', 'Duty cycle': 'Duty', 'Rise time': 'Rise', 'Fall time': 'Fall' };
const trig = () => S.trig;

/** The FFT covers 0 Hz to this frequency. */
const FFT_SIZE = 2048;
const fftTop = () => FFT_SIZE / (10 * S.tdiv) / 2;
/** The part of the FFT on the screen, in hertz. A span of 0 means the full range. */
function fftView() {
  const { span, center } = S.math; const top = fftTop();
  return span ? { low: center - span / 2, high: center + span / 2, span, center } : { low: 0, high: top, span: top, center: top / 2 };
}
/** A span that starts at 0 Hz keeps its start. Any other span keeps its center. */
function turnSpan(n) {
  const view = fftView(); const top = fftTop();
  const span = Math.max(step125(view.span, Math.sign(n)), step125(top / 100, 1));
  if (span >= top) { S.math.span = 0; return; }
  Object.assign(S.math, { span, center: view.low <= 0 ? span / 2 : clamp(view.center, span / 2, Math.max(span / 2, top - span / 2)) });
}
let centerFine = false;
function turnCenter(n) {
  const { span, center } = fftView();
  if (!S.math.span) { toast('Reduce Span to move Center'); return; }
  S.math.center = clamp(center + (n * span) / (centerFine ? 100 : 10), span / 2, Math.max(span / 2, fftTop() - span / 2));
}
const mathUnit = () => (S.math.op === 'A × B' ? 'V²' : 'V');
/** Cursor source 4 is the math trace. */
const inHz = () => S.cur.source === 4 && S.math.op === 'FFT';

/** Units, steps, screen positions and starting places for the cursors on their source. */
function cursorAxes() {
  const { source } = S.cur; const { db, ref } = S.math;
  if (inHz()) {
    const { low, high, span: wide } = fftView();
    return {
      x: { unit: 'Hz', step: wide / 500, start: [low + wide / 4, low + (3 * wide) / 4], range: [low, high], place: (f) => GRID.x + ((f - low) / wide) * GRID.w },
      y: { unit: 'dBV', step: db / 10, start: [ref - 6 * db, ref - 2 * db], range: [ref - 8 * db, ref], place: (level) => toY(4 + (level - ref) / db) },
    };
  }
  const unit = source === 4 ? S.math.scale : volts(source);
  const pos = source === 4 ? S.math.pos : S.ch[source].pos;
  return {
    x: { unit: 's', step: S.tdiv / 50, start: [-2.5 * S.tdiv - S.delay, 2.5 * S.tdiv - S.delay], range: [-5 * S.tdiv - S.delay, 5 * S.tdiv - S.delay], place: toX },
    y: { unit: source === 4 ? mathUnit() : 'V', step: unit / 50, start: [(-2 - pos) * unit, (2 - pos) * unit], range: [(-4 - pos) * unit, (4 - pos) * unit], place: (v) => toY(v / unit + pos) },
  };
}
function placeCursors(both) {
  const axes = cursorAxes();
  S.cur.y = axes.y.start;
  if (both) S.cur.x = axes.x.start;
}
/** Decibels, percent and degrees take no SI prefix. */
function reading(value, unit) {
  if (!Number.isFinite(value)) return '---';
  return /^(dB|%|°)/.test(unit) ? `${value.toFixed(1).replace('-', '−')} ${unit}` : si(value, unit);
}
/** A cursor that is off the screen comes back to the nearest edge when it is chosen. */
function fetchCursor(axis, i) {
  if (!S.cur.on) return;
  const [low, high] = cursorAxes()[axis].range; const inset = (high - low) * 0.02;
  if (S.cur[axis][i] < low || S.cur[axis][i] > high) S.cur[axis][i] = clamp(S.cur[axis][i], low + inset, high - inset);
}
const cursorKey = (axis, i) => number(`${axis.toUpperCase()}${i + 1}`,
  () => (S.cur.on ? reading(S.cur[axis][i], cursorAxes()[axis].unit) : '---'),
  (count) => { S.cur[axis][i] += count * cursorAxes()[axis].step; },
  { focus: () => fetchCursor(axis, i), push: () => { entryKey = entryKey === 5 ? 2 : entryKey + 1; menuKeys()[entryKey].focus(); } });

const MENUS = {
  ch0: channelMenu(0), ch1: channelMenu(1), ch2: channelMenu(2), ch3: channelMenu(3),
  trigger: () => [
    field('Trigger type', trig, 'type', ['Edge', 'Pulse width']),
    field('Source', trig, 'source', [0, 1, 2, 3, 4, 5], sourceNames),
    ...(S.trig.type === 'Edge'
      ? [field('Slope', trig, 'slope', ['Rising', 'Falling', 'Either'])]
      : [field('Polarity', trig, 'polarity', ['Positive', 'Negative']), field('When', trig, 'when', ['Shorter', 'Longer']),
        number('Time', () => si(S.trig.width, 's'), (n) => { S.trig.width = clamp(grow(S.trig.width, n), 1e-8, 1); })]),
    field('Coupling', trig, 'coupling', ['DC', 'LF reject', 'HF reject']),
    number('Holdoff', () => si(S.trig.holdoff, 's'), (n) => { S.trig.holdoff = clamp(grow(S.trig.holdoff, n), 6e-8, 1); }),
    ...(S.trig.source === 4 ? [field('EXT probe', trig, 'ext', [1, 10], ['1x', '10x'])] : []),
  ],
  measure: () => [
    field(PAIRED.includes(S.meas.type) ? 'Source 1' : 'Source', () => S.meas, 'source', [0, 1, 2, 3], channelNames),
    field('Type', () => S.meas, 'type', Object.keys(MEASURES)),
    ...(PAIRED.includes(S.meas.type) ? [field('Source 2', () => S.meas, 'to', [0, 1, 2, 3], channelNames)] : []),
    action('Readout', 'Add', () => {
      const { source, type, list } = S.meas;
      const to = PAIRED.includes(type) ? S.meas.to : null;
      if (to === source) { toast('Choose two different sources'); return; }
      const off = [source, to].find((i) => i !== null && !S.ch[i].on);
      if (off !== undefined) toast(`CH${off + 1} is off`);
      if (!list.some((m) => m.source === source && m.type === type && m.to === to)) list.push({ source, type, to });
      if (list.length > 4) list.shift();
    }),
    action('Readouts', 'Clear all', () => { S.meas.list = []; readings = []; }),
  ],
  cursors: [
    choice('Cursors', () => S.cur.on, (on) => {
      S.cur.on = on;
      if (on) placeCursors(true);
    }, [false, true], ['Off', 'On']),
    choice('Source', () => S.cur.source, (source) => {
      const before = inHz();
      S.cur.source = source;
      placeCursors(before !== inHz());
    }, [0, 1, 2, 3, 4], [...channelNames, 'Math']),
    cursorKey('x', 0), cursorKey('x', 1), cursorKey('y', 0), cursorKey('y', 1),
  ],
  math: () => [
    choice('Function', () => S.math.op, (op) => {
      Object.assign(S.math, { op, pos: 0, scale: op === 'A × B' ? volts(S.math.a) * volts(S.math.b) : volts(S.math.a) });
      if (S.cur.source === 4) placeCursors(true);
    }, ['Off', 'A + B', 'A − B', 'A × B', 'FFT']),
    field(S.math.op === 'FFT' ? 'Source' : 'Source A', () => S.math, 'a', [0, 1, 2, 3], channelNames),
    ...(S.math.op === 'FFT'
      ? [number('Span', () => (S.math.span ? si(S.math.span, 'Hz') : 'Full'), turnSpan, { slow: true }),
      number('Center', () => si(fftView().center, 'Hz'), turnCenter, { slow: !centerFine, push: () => { centerFine = !centerFine; toast(centerFine ? 'Fine center' : 'Coarse center'); } }),
      number('Scale', () => `${S.math.db} dB/`, (n) => { S.math.db = clamp(step125(S.math.db, -Math.sign(n)), 1, 20); }, { slow: true }),
      number('Top level', () => reading(S.math.ref, 'dBV'), (n) => { S.math.ref = clamp(S.math.ref + n, -100, 60); }),
      field('Window', () => S.math, 'window', ['Hann', 'Flat top', 'Rectangular'])]
      : [field('Source B', () => S.math, 'b', [0, 1, 2, 3], channelNames),
        number('Scale', () => `${si(S.math.scale, mathUnit())}/`, (n) => { S.math.scale = clamp(step125(S.math.scale, -Math.sign(n)), 1e-3, 1e3); }, { slow: true }),
        number('Position', () => `${S.math.pos.toFixed(1).replace('-', '−')} div`, (n) => { S.math.pos = clamp(Math.round((S.math.pos + n * 0.1) * 10) / 10, -8, 8); })]),
  ],
  acquire: () => [
    field('Mode', () => S.acq, 'mode', ['Sample', 'Peak detect', 'Average']),
    field('Averages', () => S.acq, 'count', [4, 16, 64, 256]),
    field('Memory', () => S.acq, 'depth', ['10k', '100k']),
  ],
  display: [
    number('Trace', () => `${S.disp.trace}%`, (n) => { S.disp.trace = clamp(S.disp.trace + 5 * n, 10, 100); }),
    number('Grid', () => `${S.disp.grid}%`, (n) => { S.disp.grid = clamp(S.disp.grid + 5 * n, 0, 100); }),
  ],
};
const MENU_NAMES = { trigger: 'Trigger', measure: 'Measure', cursors: 'Cursors', math: 'Math', acquire: 'Acquire', display: 'Display' };
/** The channel whose menu is open, or -1. */
const menuChannel = () => (menu.startsWith('ch') ? Number(menu[2]) : -1);
const menuName = () => MENU_NAMES[menu] ?? `Channel ${menuChannel() + 1}`;

/** The six keys on show. A longer menu keeps the last key for its next page. */
function menuKeys() {
  const all = typeof MENUS[menu] === 'function' ? MENUS[menu]() : MENUS[menu];
  if (all.length <= 6) return all;
  const pages = Math.ceil(all.length / 5);
  page %= pages;
  const keys = Array.from({ length: 5 }, (_, i) => all[page * 5 + i]);
  return [...keys, action('More', `${page + 1} of ${pages}`, () => { page += 1; entryKey = null; hidePop(); })];
}

function hidePop() { $('pop').hidden = true; }
/** Show the choices of a softkey. Without a time limit the list stays until a choice or a press elsewhere. */
function showPop(index, limit) {
  const item = menuKeys()[index];
  if (!item?.options || item.options.length < 3) return hidePop();
  const pop = $('pop');
  pop.replaceChildren(...item.names.map((name, i) => el('button', {
    type: 'button', textContent: name, className: i === item.index() ? 'on' : '', tabIndex: -1,
    onclick: () => { item.pick(i); hidePop(); refresh(); },
  })));
  pop.classList.toggle('wide', item.names.length > 10);
  pop.hidden = false;
  pop.style.left = `${Math.min(12 + index * 83.800, 512 - pop.offsetWidth)}px`;
  clearTimeout(showPop.timer);
  if (limit) showPop.timer = setTimeout(hidePop, limit);
}

function pressSoft(index) {
  const item = menuKeys()[index];
  if (!item) return;
  if (item.press) item.press();
  else if (item.options) {
    const waiting = item.options.length > 2 && (entryKey !== index || $('pop').hidden);
    if (!waiting) item.pick((item.index() + 1) % item.options.length);
    entryKey = index;
    showPop(index);
  } else { entryKey = index; item.focus?.(); }
}
function turnEntry(count) {
  if (entryKey === null) entryKey = menuKeys().findIndex((item) => item?.turn);
  if (entryKey < 0) { entryKey = null; return; }
  const item = menuKeys()[entryKey];
  if (!item?.turn) return;
  item.turn(item.options || item.slow ? Math.sign(count) : count);
  // The value is already set, so this list closes by itself.
  showPop(entryKey, 4000);
}
function pushEntry() {
  hidePop();
  if (entryKey !== null) menuKeys()[entryKey]?.push?.();
}

// ---------------------------------------------------------------- Panel

function buildPanel() {
  for (let i = 0; i < 6; i++) {
    $('soft-keys').append(key('', () => pressSoft(i), { ariaLabel: `Softkey ${i + 1}` }));
  }
  watchers.push(() => {
    const items = menuKeys();
    $('soft-labels').replaceChildren(...[0, 1, 2, 3, 4, 5].map((i) => {
      const item = items[i];
      if (!item) return el('span', { className: 'none' });
      return el('button', { type: 'button', tabIndex: -1, className: entryKey === i ? 'active' : '', onclick: () => { pressSoft(i); refresh(); } }, item.label, el('b', {}, item.text()));
    }));
    [...$('soft-keys').children].forEach((soft, i) => { soft.ariaLabel = items[i] ? `${menuName()} ${items[i].label}, ${items[i].text()}` : `Softkey ${i + 1}, unused`; });
  });
  document.addEventListener('pointerdown', (event) => {
    if (!event.target.closest('#pop, #soft-keys, #soft-labels, #g-entry')) hidePop();
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hidePop(); });

  // Horizontal
  const timeKnob = knob({
    name: 'Time per division', size: 50, marks: 'time', text: () => `${si(S.tdiv, 's')} per division`,
    turn: (n) => { S.tdiv = clamp(S.tfine ? S.tdiv * 0.98 ** n : step125(S.tdiv, -n), 5e-9, 0.1); toast(`${si(S.tdiv, 's')}/div`); },
    push: () => { S.tfine = !S.tfine; toast(S.tfine ? 'Fine time scale' : 'Coarse time scale'); },
  });
  watchers.push(() => timeKnob.dial.fine(S.tfine));
  $('g-horizontal').append(timeKnob, knob({
    name: 'Horizontal position', size: 34, marks: 'side', travel: 2, quick: true, text: () => si(-S.delay, 's'),
    turn: (n) => { S.delay += n * S.tdiv / 20; toast(`Trigger delay ${si(-S.delay, 's')}`); },
    push: () => { S.delay = 0; },
  }));

  // Run control
  const run = key('Run / Stop', () => {
    if (S.run) stop(); else { S.run = true; S.single = false; forced = false; }
  });
  const single = key('Single', () => { S.run = true; S.single = true; forced = false; armedAt = now(); capture = null; });
  watchers.push(() => {
    run.classList.add('lit');
    run.style.setProperty('--lamp', S.run && !S.single ? '#6fe58a' : '#ff8b80');
    if (S.single) run.classList.remove('lit');
    single.classList.toggle('lit', S.single);
  });
  $('g-run').append(run, single, key('Auto Scale', () => withUndo('Auto Scale', autoScale)),
    key('Default Setup', () => withUndo('Default Setup', () => { S = defaults(); selected = 0; openMenu('ch0'); capture = null; })));

  // Entry and tools
  const inList = () => { const item = menuKeys()[entryKey ?? menuKeys().findIndex((each) => each?.turn)]; return Boolean(item?.options || item?.slow); };
  $('g-entry').append(knob({ name: 'Entry', size: 46, travel: () => (inList() ? 14 : 2), detent: () => (inList() ? 24 : 9), turn: turnEntry, push: pushEntry, quick: true, color: '#7fb0ff' }));
  for (const [label, name] of [['Measure', 'measure'], ['Cursors', 'cursors'], ['Math', 'math'], ['Acquire', 'acquire'], ['Display', 'display']]) {
    const tool = key(label, () => openMenu(name));
    watchers.push(() => tool.classList.toggle('lit', menu === name));
    $('g-tools').append(tool);
  }
  $('g-tools').append(key('Help', () => $('help-dialog').showModal()), key('Light/Dark', switchTheme), key('Reset Bench', () => withUndo('Reset Bench', resetBench, true), { title: 'Return the bench and scope to the starting setup' }));

  // Vertical
  for (let i = 0; i < 4; i++) {
    const scale = knob({
      name: `Channel ${i + 1} volts per division`, size: 50, marks: 'volts', color: COLORS[i], text: () => `${si(volts(i), 'V')} per division`,
      turn: (n) => {
        const ch = S.ch[i];
        ch.scale = clamp(ch.fine ? ch.scale * 0.98 ** n : step125(ch.scale, -n), 2e-3, 5);
        toast(`CH${i + 1} ${si(volts(i), 'V')}/div`);
      },
      push: () => { S.ch[i].fine = !S.ch[i].fine; toast(`CH${i + 1} ${S.ch[i].fine ? 'fine' : 'coarse'} scale`); },
    });
    const button = key(String(i + 1), () => pressChannel(i), { ariaLabel: `Channel ${i + 1}` });
    button.style.setProperty('--lamp', COLORS[i]);
    const position = knob({
      name: `Channel ${i + 1} position`, size: 32, marks: 'height', color: COLORS[i], travel: 2, quick: true, text: () => `${S.ch[i].pos.toFixed(2)} divisions`,
      turn: (n) => { S.ch[i].pos = clamp(S.ch[i].pos + n * 0.05, -8, 8); toast(`CH${i + 1} position ${si(S.ch[i].pos * volts(i), 'V')}`); },
      push: () => { S.ch[i].pos = 0; },
    });
    watchers.push(() => {
      scale.dial.fine(S.ch[i].fine);
      button.classList.toggle('lit', S.ch[i].on);
      button.classList.toggle('dim', !S.ch[i].on);
      button.ariaPressed = String(S.ch[i].on);
    });
    $('g-vertical').append(el('div', { className: 'column' }, scale, button, position));
  }

  // Trigger
  $('g-trigger').append(
    knob({
      name: 'Trigger level', size: 38, travel: 2, quick: true, caption: 'Level', color: '#ffb25e', text: () => si(S.trig.level, 'V'),
      turn: (n) => setLevel(S.trig.level + n * triggerVolts() / 20),
      push: () => { const input = inputs(S.trig.source); setLevel((input.low + input.high) / 2); },
    }),
    ...(() => {
      const button = key('Menu', () => openMenu('trigger'));
      watchers.push(() => button.classList.toggle('lit', menu === 'trigger'));
      // One key holds both modes, and the active one is lit.
      const modes = ['Auto', 'Normal'].map((name) => el('span', {}, name));
      const mode = key('', () => { S.trig.mode = S.trig.mode === 'Auto' ? 'Normal' : 'Auto'; toast(`${S.trig.mode} trigger mode`); });
      mode.classList.add('mode');
      mode.append(...modes);
      watchers.push(() => {
        modes.forEach((half) => half.classList.toggle('on', half.textContent === S.trig.mode));
        mode.title = mode.ariaLabel = `Trigger mode, ${S.trig.mode}`;
      });
      return [button, mode];
    })(),
    key('Force', () => { forced = S.run; }),
  );
  ['1', '2', '3', '4', 'EXT'].forEach((name, i) => {
    const input = el('div', { className: 'bnc', style: `left:${554 + 88 * i}px` }, el('span', {}, name));
    input.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 42 42"><circle cx="21" cy="21" r="19" fill="none" stroke="${i === 4 ? '#8b94a0' : COLORS[i]}" stroke-width="2.500"/>
      <path d="M21 4l14.700 8.500v17L21 38 6.300 29.500v-17z" fill="url(#steel)" stroke="#59626d" stroke-width=".8"/><circle cx="21" cy="21" r="12.500" fill="url(#steel)" stroke="#4b535d"/></svg>`);
    $('bncs').append(input);
  });
}

// ---------------------------------------------------------------- Acquisition

let capture = null;
let armedAt = now();
let forced = false;
let state = 'Auto';

/** What an input sees, in displayed volts. Source 5 is the mains line. */
function inputs(i) {
  if (i === 5) return { fn: (t) => Math.sin(TAU * MAINS * t), T: 1 / MAINS, low: -1, high: 1 };
  const probe = probeAt(i);
  const settings = i < 4 ? S.ch[i] : { ratio: S.trig.ext, coupling: 'DC', invert: false };
  const ten = probe.ten;
  const gain = (settings.ratio / (ten ? 10 : 1)) * (settings.invert ? -1 : 1);
  if (!probe.node) {
    const hum = (t) => gain * (0.03 * Math.sin(TAU * MAINS * t) + 0.008 * Math.sin(TAU * 3 * MAINS * t));
    return { fn: hum, T: 1 / MAINS, low: -0.03, high: 0.03, open: true };
  }
  const { fn, slow, T, mean, low, high, once } = node(probe.node);
  const off = settings.coupling === 'AC' ? mean : 0;
  const trim = ten && probe.node !== 'gnd' ? probe.trim : 0;
  const hum = probe.grounded ? 0 : 0.4;
  const seen = (t) => {
    let v = fn(t) - off;
    if (trim) v += trim * (fn(t) - slow(t));
    if (hum) v += hum * Math.sin(TAU * MAINS * t) + 0.1 * hum * Math.sin(TAU * 7 * MAINS * t);
    return gain * v;
  };
  const ends = [gain * (low - off), gain * (high - off)];
  return { fn: seen, T, once, low: Math.min(...ends), high: Math.max(...ends) };
}

function findTrigger() {
  const { source, slope } = S.trig;
  const level = source === 5 ? 0 : S.trig.level;
  const input = inputs(source);
  const dead = source === 4 ? 0.03 : triggerVolts() * 0.15;
  const search = (start, step, count) => {
    let low = false; let high = false; let before = start;
    for (let i = 0; i < count; i++) {
      const t = start + i * step;
      const v = input.fn(t);
      const rising = low && v >= level;
      const falling = high && v <= level;
      if ((rising && slope !== 'Falling') || (falling && slope !== 'Rising')) {
        let a = before; let b = t;
        for (let j = 0; j < 30; j++) { const m = (a + b) / 2; if ((input.fn(m) >= level) === rising) b = m; else a = m; }
        return b;
      }
      if (rising) low = false;
      if (falling) high = false;
      if (v < level - dead) low = true;
      if (v > level + dead) high = true;
      before = t;
    }
    return null;
  };
  if (input.once) {
    if (pressedAt < armedAt) return null;
    const found = search(pressedAt - 2e-5, 2e-6, 1000);
    armedAt = now();
    return found;
  }
  return search(now() + Math.random() * input.T, input.T / 600, 1400);
}

function stop() { S.run = false; S.single = false; state = 'Stop'; }

/** Math also acquires its sources while their traces are off. */
function acquired(i) {
  const { op, a, b } = S.math;
  return S.ch[i].on || (op !== 'Off' && (a === i || (op !== 'FFT' && b === i)));
}
const memory = () => (S.acq.depth === '10k' ? 1e4 : 1e5);
const sampleRate = () => Math.min(1e9 / [1, 1, 2, 4, 4][[0, 1, 2, 3].filter(acquired).length], memory() / (10 * S.tdiv));

function acquire() {
  if (!S.run) { state = 'Stop'; return; }
  const live = S.ch.map((_, i) => (acquired(i) ? inputs(i) : null));
  const times = [];
  let triggered = true;
  for (let i = 0; i < (S.single ? 1 : 3); i++) {
    const t = findTrigger();
    if (t !== null) times.push(t);
  }
  if (!times.length) {
    triggered = false;
    if (S.trig.mode === 'Normal' && !forced || S.single && !forced) { state = 'Wait'; return; }
    for (let i = 0; i < 3; i++) times.push(now() + Math.random() * 0.05);
  }
  forced = false;
  state = triggered ? 'Trig’d' : 'Auto';
  // The record keeps its own sample rate and length, measured from the trigger.
  const rate = sampleRate(); const half = memory() / rate / 2;
  capture = { times, live, rate, from: -S.delay - half, to: -S.delay + half };
  if (S.single) { stop(); refresh(); }
}

function autoScale() {
  const found = [0, 1, 2, 3].map(inputs).map((input, i) => ({ input, i })).filter(({ input }) => !input.open && input.high - input.low > 0.005);
  if (!found.length) { toast('No signals found'); return false; }
  const room = { 1: 5.5, 2: 3.4, 3: 2.3, 4: 1.7 }[found.length];
  S.ch.forEach((ch, i) => { ch.on = found.some((f) => f.i === i); });
  found.forEach(({ input, i }, order) => {
    const ch = S.ch[i];
    let scale = 5;
    while (scale > 2e-3 && (input.high - input.low) / (step125(scale, -1) * ch.ratio) <= room) scale = step125(scale, -1);
    const slot = 4 - (8 / found.length) * (order + 0.5);
    // Keep the ground level on the screen. The coupling is left as it was set.
    const middle = (input.low + input.high) / 2;
    while (scale < 5 && Math.abs(slot - middle / (scale * ch.ratio)) > 4.4) scale = step125(scale, 1);
    Object.assign(ch, { scale, fine: false });
    ch.pos = clamp(Math.round((slot - middle / volts(i)) * 20) / 20, -8, 8);
  });
  const first = found[0];
  Object.assign(S, { tdiv: clamp(step125(first.input.T * 0.2, 1), 5e-9, 0.1), delay: 0, run: true, single: false, tfine: false });
  const input = inputs(first.i);
  Object.assign(S.trig, { type: 'Edge', source: first.i, slope: 'Rising', mode: 'Auto', coupling: 'DC', level: (input.low + input.high) / 2 });
  selected = first.i;
  openMenu(`ch${first.i}`);
}

// ---------------------------------------------------------------- Screen

const SCREEN = { w: 500, h: 316 };
const GRID = { x: 20, y: 30, w: 356, h: 272 };
const COLUMNS = 712;
const noise = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.07;
const quiet = () => (S.acq.mode === 'Average' ? noise() / Math.sqrt(S.acq.count) : noise());
const toX = (t) => GRID.x + ((t + S.delay) / (10 * S.tdiv) + 0.5) * GRID.w;
const toY = (divisions) => GRID.y + GRID.h / 2 - divisions * (GRID.h / 8);
const windowStart = () => -5 * S.tdiv - S.delay;

/** Whether a time from the trigger lies inside the captured record. */
const recorded = (t) => t >= capture.from && t <= capture.to;

function drawTrace(g, fn, period, unit, pos, start) {
  const dt = (10 * S.tdiv) / COLUMNS;
  const many = dt > period / 40 ? 10 : 1;
  let down = false;
  g.beginPath();
  for (let i = 0; i < COLUMNS; i++) {
    if (!recorded(windowStart() + i * dt)) { down = false; continue; }
    const x = GRID.x + (i / COLUMNS) * GRID.w;
    let low = Infinity; let high = -Infinity;
    for (let j = 0; j < many; j++) {
      const v = fn(start + (i + (many > 1 ? Math.random() : 0)) * dt) / unit + quiet();
      if (v < low) low = v;
      if (v > high) high = v;
    }
    const y = toY(clamp(low + pos, -4.1, 4.1));
    if (down) g.lineTo(x, y); else g.moveTo(x, y);
    down = true;
    if (many > 1) g.lineTo(x, toY(clamp(high + pos, -4.1, 4.1)));
  }
  glow(g);
}
/** Stroke a trace with a soft halo, like phosphor behind glass. */
function glow(g) {
  const { globalAlpha, lineWidth } = g;
  g.globalAlpha = globalAlpha * 0.16; g.lineWidth = 4;
  g.stroke();
  g.globalAlpha = globalAlpha; g.lineWidth = lineWidth;
  g.stroke();
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos((TAU * k) / size); const s = -Math.sin((TAU * k) / size);
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const x = re[b] * c - im[b] * s; const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }
}
const WINDOWS = {
  Hann: [0.5, 0.5], Rectangular: [1], 'Flat top': [0.21558, 0.41663, 0.27726, 0.08358, 0.00695],
};
function drawSpectrum(g, fn, start) {
  const n = FFT_SIZE; const dt = (10 * S.tdiv) / n;
  const re = new Float64Array(n); const im = new Float64Array(n);
  const terms = WINDOWS[S.math.window];
  for (let i = 0; i < n; i++) {
    let weight = 0;
    terms.forEach((a, k) => { weight += (k % 2 ? -a : a) * Math.cos((TAU * k * i) / n); });
    re[i] = (weight / terms[0]) * ((recorded(windowStart() + i * dt) ? fn(start + i * dt) : 0) + quiet() * volts(S.math.a) * 0.4);
  }
  fft(re, im);
  const { db, ref } = S.math; const { low, high, span } = fftView();
  const bin = fftTop() / (n / 2);
  const first = Math.max(0, Math.ceil(low / bin)); const end = Math.min(n / 2, Math.floor(high / bin));
  g.beginPath();
  for (let k = first; k <= end; k++) {
    const rms = (Math.hypot(re[k], im[k]) * (k ? Math.SQRT2 : 1)) / n;
    const y = toY(clamp(4 + (20 * Math.log10(rms + 1e-9) - ref) / db, -4, 4));
    const x = GRID.x + ((k * bin - low) / span) * GRID.w;
    if (k > first) g.lineTo(x, y); else g.moveTo(x, y);
  }
  glow(g);
  // Label the edges, since the time and voltage readouts do not apply to this trace.
  g.fillStyle = MATH_COLOR; g.font = '10px system-ui'; g.textBaseline = 'middle';
  g.fillText(reading(ref, 'dBV'), GRID.x + 4, GRID.y + 9);
  g.fillText(si(low, 'Hz'), GRID.x + 4, GRID.y + GRID.h - 8);
  g.textAlign = 'right';
  g.fillText(si(high, 'Hz'), GRID.x + GRID.w - 4, GRID.y + GRID.h - 8);
  g.textAlign = 'left';
}

/** These readings survive a trace that runs off the screen. */
const STEADY = ['Frequency', 'Period', 'Delay', 'Phase'];
let offScreen = false;

function measure(type, source, other = null) {
  if (!capture?.live[source]) return NaN;
  // Read the part of the record that is on the screen.
  const from = Math.max(windowStart(), capture.from); const to = Math.min(windowStart() + 10 * S.tdiv, capture.to);
  if (to <= from) return NaN;
  const n = 4000; const start = capture.times.at(-1) + from; const dt = (to - from) / n;
  const { pos } = S.ch[source];
  const unit = volts(source);
  const read = (i) => {
    const { fn } = capture.live[i];
    const p = S.ch[i].pos; const u = volts(i);
    return Float64Array.from({ length: n }, (_, k) => {
      const place = fn(start + k * dt) / u + p;
      if (Math.abs(place) > 4) offScreen = true;
      return (clamp(place, -4, 4) - p) * u;
    });
  };
  const v = read(source);
  const max = Math.max(...v); const min = Math.min(...v);
  if (type === 'Peak to peak') return max - min;
  if (type === 'Maximum') return max;
  if (type === 'Minimum') return min;
  const mean = v.reduce((a, b) => a + b, 0) / n;
  if (type === 'Mean') return mean;
  if (type === 'DC RMS') return Math.sqrt(v.reduce((a, b) => a + b * b, 0) / n);
  if (type === 'AC RMS') return Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const middle = (max + min) / 2;
  const level = (part) => {
    const sorted = part.sort();
    // Use the flat part of a pulse, or the peak of a smooth wave.
    const mid = sorted[Math.floor(sorted.length / 2)];
    const flat = part.filter((x) => Math.abs(x - mid) < 0.02 * (max - min)).length > part.length * 0.4;
    return flat ? mid : null;
  };
  const top = level(v.filter((x) => x > middle)) ?? max;
  const base = level(v.filter((x) => x <= middle)) ?? min;
  if (type === 'Top') return top;
  if (type === 'Base') return base;
  if (type === 'Amplitude') return top - base;
  if (type === 'Overshoot') return (100 * (max - top)) / (top - base);
  if (max - min < unit * 0.2) return NaN;

  const crossings = (wave, half, dead) => {
    const found = []; let up = null;
    for (let k = 1; k < n; k++) {
      if (up !== true && wave[k] > half + dead) { if (up === false) found.push({ up: true, k }); up = true; }
      if (up !== false && wave[k] < half - dead) { if (up === true) found.push({ up: false, k }); up = false; }
    }
    for (const c of found) {
      let k = c.k;
      while (k > 1 && (wave[k - 1] > half) === c.up) k--;
      c.t = (k - 1 + (half - wave[k - 1]) / (wave[k] - wave[k - 1])) * dt;
    }
    return found;
  };
  const list = crossings(v, (top + base) / 2, (top - base) * 0.1);
  const ups = list.filter((c) => c.up); const downs = list.filter((c) => !c.up);
  const period = ups.length > 1 ? (ups.at(-1).t - ups[0].t) / (ups.length - 1) : downs.length > 1 ? (downs.at(-1).t - downs[0].t) / (downs.length - 1) : NaN;
  const width = (up) => { const i = list.findIndex((c, k) => c.up === up && list[k + 1]); return i < 0 ? NaN : list[i + 1].t - list[i].t; };
  if (type === 'Period') return period;
  if (type === 'Frequency') return 1 / period;
  if (type === '+ Width') return width(true);
  if (type === '− Width') return width(false);
  if (type === 'Duty cycle') return (100 * width(true)) / period;
  if (type === 'Rise time' || type === 'Fall time') {
    const c = (type === 'Rise time' ? ups : downs)[0];
    if (!c) return NaN;
    const from = base + (c.up ? 0.1 : 0.9) * (top - base); const to = base + (c.up ? 0.9 : 0.1) * (top - base);
    let a = Math.round(c.t / dt); let b = a;
    while (a > 0 && (v[a] > from) === c.up) a--;
    while (b < n - 1 && (v[b] < to) === c.up) b++;
    const at = (k, goal, back) => (k + (back ? 1 : -1) * Math.abs((goal - v[k]) / (v[k + (back ? 1 : -1)] - v[k] || 1))) * dt;
    return at(b, to, false) - at(a, from, true);
  }
  if (other === null || !capture.live[other] || !ups.length) return NaN;
  const w = read(other);
  const high = Math.max(...w); const low = Math.min(...w);
  if (high - low < volts(other) * 0.2) return NaN;
  const match = crossings(w, (high + low) / 2, (high - low) * 0.1).filter((c) => c.up).map((c) => c.t - ups[Math.floor(ups.length / 2)].t).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  if (type === 'Delay') return match ?? NaN;
  // An edge more than a period away belongs to an unrelated signal, which has no phase.
  return Math.abs(match) <= period ? 360 * (match / period - Math.round(match / period)) : NaN;
}
let readings = []; let readAt = 0;

function draw() {
  const canvas = $('screen');
  const density = Math.min(3, Math.max(1, (window.devicePixelRatio || 1) * stageScale));
  if (canvas.width !== Math.round(SCREEN.w * density)) { canvas.width = Math.round(SCREEN.w * density); canvas.height = Math.round(SCREEN.h * density); }
  const g = canvas.getContext('2d');
  g.setTransform(density, 0, 0, density, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, SCREEN.w, SCREEN.h);

  // Grid, with brighter center axes
  const lines = (alpha, draw) => { g.strokeStyle = `rgba(165,180,200,${alpha * S.disp.grid / 35})`; g.beginPath(); draw(); g.stroke(); };
  g.lineWidth = 0.7;
  lines(0.27, () => {
    for (let i = 0; i <= 10; i++) { const x = GRID.x + (i * GRID.w) / 10; g.moveTo(x, GRID.y); g.lineTo(x, GRID.y + GRID.h); }
    for (let i = 0; i <= 8; i++) { const y = GRID.y + (i * GRID.h) / 8; g.moveTo(GRID.x, y); g.lineTo(GRID.x + GRID.w, y); }
  });
  lines(0.55, () => {
    const middle = GRID.x + GRID.w / 2;
    g.rect(GRID.x, GRID.y, GRID.w, GRID.h);
    g.moveTo(GRID.x, toY(0)); g.lineTo(GRID.x + GRID.w, toY(0)); g.moveTo(middle, GRID.y); g.lineTo(middle, GRID.y + GRID.h);
    for (let i = 0; i <= 50; i++) { const x = GRID.x + (i * GRID.w) / 50; g.moveTo(x, toY(0) - 2.5); g.lineTo(x, toY(0) + 2.5); }
    for (let i = 0; i <= 40; i++) { const y = GRID.y + (i * GRID.h) / 40; g.moveTo(middle - 2.5, y); g.lineTo(middle + 2.5, y); }
  });

  // Traces, with the selected channel on top
  g.save();
  g.beginPath(); g.rect(GRID.x, GRID.y, GRID.w, GRID.h); g.clip();
  g.lineWidth = 1.2; g.lineJoin = 'round';
  let noMath = false;
  if (capture) {
    const alpha = (S.disp.trace / 100) * (capture.times.length > 1 ? 0.62 : 1);
    const order = [0, 1, 2, 3].filter((i) => S.ch[i].on && capture.live[i]).sort((a, b) => (a === selected) - (b === selected));
    for (const i of order) {
      const { fn, T } = capture.live[i];
      g.strokeStyle = COLORS[i]; g.globalAlpha = alpha;
      for (const t of capture.times) drawTrace(g, fn, T, volts(i), S.ch[i].pos, t + windowStart());
    }
    const { op, a, b, scale } = S.math;
    const A = capture.live[a]; const B = capture.live[b];
    g.strokeStyle = MATH_COLOR; g.globalAlpha = 1;
    const start = capture.times.at(-1) + windowStart();
    noMath = op !== 'Off' && !(A && (op === 'FFT' || B));
    if (op === 'FFT' && A) drawSpectrum(g, A.fn, start);
    else if (op !== 'Off' && A && B) {
      const join = { 'A + B': (x, y) => x + y, 'A − B': (x, y) => x - y, 'A × B': (x, y) => x * y }[op];
      drawTrace(g, (t) => join(A.fn(t), B.fn(t)), Math.min(A.T, B.T), scale, S.math.pos, start);
    }
    g.globalAlpha = 1;
  }

  // Cursors
  const { cur } = S;
  if (cur.on) {
    const axes = cursorAxes();
    g.strokeStyle = '#ffb25e'; g.fillStyle = '#ffb25e'; g.font = '10px system-ui'; g.textBaseline = 'alphabetic';
    cur.x.forEach((value, i) => { const x = axes.x.place(value); g.setLineDash(i ? [2, 3] : [6, 3]); g.beginPath(); g.moveTo(x, GRID.y); g.lineTo(x, GRID.y + GRID.h); g.stroke(); g.fillText(`X${i + 1}`, x + 3, GRID.y + 22); });
    cur.y.forEach((value, i) => { const y = axes.y.place(value); g.setLineDash(i ? [2, 3] : [6, 3]); g.beginPath(); g.moveTo(GRID.x, y); g.lineTo(GRID.x + GRID.w, y); g.stroke(); g.fillText(`Y${i + 1}`, GRID.x + GRID.w - 16, y - 3); });
    g.setLineDash([]);
  }
  const source = S.trig.source;
  const triggerY = source < 4 ? toY(S.trig.level / volts(source) + S.ch[source].pos) : toY(S.trig.level);
  if (levelShown) { g.strokeStyle = '#ffb25e'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(GRID.x, triggerY); g.lineTo(GRID.x + GRID.w, triggerY); g.stroke(); g.setLineDash([]); }
  g.restore();

  // Markers
  g.font = '700 10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const marks = S.ch.map((ch, i) => ({ on: ch.on, pos: ch.pos, color: COLORS[i], name: String(i + 1) }));
  marks.push({ on: !['Off', 'FFT'].includes(S.math.op) && !noMath, pos: S.math.pos, color: MATH_COLOR, name: 'M' });
  marks.forEach(({ on, pos, color, name }) => {
    if (!on) return;
    const y = clamp(toY(pos), GRID.y, GRID.y + GRID.h);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(2, y - 6); g.lineTo(12, y - 6); g.lineTo(18, y); g.lineTo(12, y + 6); g.lineTo(2, y + 6); g.fill();
    g.fillStyle = '#000'; g.fillText(name, 8, y + 0.5);
  });
  g.fillStyle = '#ffb25e';
  const mark = clamp(toX(0), GRID.x, GRID.x + GRID.w);
  g.beginPath(); g.moveTo(mark - 5, GRID.y - 1); g.lineTo(mark + 5, GRID.y - 1); g.lineTo(mark, GRID.y + 7); g.fill();
  if (source < 4 && S.ch[source].on) {
    const y = clamp(triggerY, GRID.y, GRID.y + GRID.h);
    g.beginPath(); g.moveTo(GRID.x + GRID.w + 8, y - 5); g.lineTo(GRID.x + GRID.w, y); g.lineTo(GRID.x + GRID.w + 8, y + 5); g.fill();
  }

  // Top band. Each channel shows its scale over its input settings.
  const small = '10.500px system-ui'; const bold = '600 12.500px system-ui';
  g.textAlign = 'left';
  S.ch.forEach((ch, i) => {
    const x = 1 + i * 73;
    if (i === menuChannel()) {
      g.globalAlpha = 0.2; g.fillStyle = COLORS[i]; g.beginPath(); g.roundRect(x, 1, 71, 27, 4); g.fill();
      g.globalAlpha = 1; g.strokeStyle = COLORS[i]; g.lineWidth = 1; g.stroke();
    }
    g.fillStyle = ch.on ? COLORS[i] : '#262b32';
    g.beginPath(); g.roundRect(x + 2, 2.5, 13, 13, 3); g.fill();
    g.font = bold;
    g.fillStyle = ch.on ? '#000' : '#8a94a1'; g.fillText(String(i + 1), x + 5, 9.5);
    g.fillStyle = ch.on ? COLORS[i] : '#8a94a1';
    if (ch.on) g.fillText(`${si(volts(i), 'V')}/`, x + 18, 9.5, 51);
    g.font = small;
    g.fillText(ch.on ? `${ch.coupling} ${ch.ratio}x${ch.limit ? ' BW' : ''}${ch.invert ? ' Inv' : ''}` : 'Off', x + 3, 22, 66);
  });
  g.fillStyle = '#fff'; g.font = bold;
  g.fillText(`${si(S.tdiv, 's')}/`, 298, 9.5, 58);
  g.fillText(si(-S.delay, 's'), 362, 9.5, 66);
  g.fillStyle = '#a3adb9'; g.font = small;
  g.fillText('Time', 298, 22);
  g.fillText('Delay', 362, 22);
  g.textAlign = 'right';
  g.fillText('Trigger', 497, 22);
  g.fillStyle = { Stop: '#ff8b80', Wait: '#ffd83d', Auto: '#ffd83d' }[state] ?? '#6fe58a'; g.font = bold;
  g.fillText(state, 497, 9.5);
  g.textAlign = 'left';

  // Menu name, in the color of its channel
  const owner = menuChannel();
  g.fillStyle = owner < 0 ? '#cfd6df' : COLORS[owner];
  g.font = '600 11px system-ui';
  const heading = `${menuName()}${owner >= 0 && !S.ch[owner].on ? ', off' : ''}`;
  g.fillText(heading, 2, 309.5);
  g.globalAlpha = 0.45; g.fillRect(g.measureText(heading).width + 8, 309, 490 - g.measureText(heading).width, 1); g.globalAlpha = 1;

  // Side bar
  const left = 390; const right = 497;
  let y = GRID.y;
  const title = (text, note = '') => {
    g.fillStyle = '#20262e'; g.fillRect(left - 4, y, right - left + 7, 14);
    g.fillStyle = '#b3bdc9'; g.font = '600 11px system-ui'; g.fillText(text, left, y + 7.5);
    if (note) { g.fillStyle = '#fff'; g.textAlign = 'right'; g.fillText(note, right, y + 7.5); g.textAlign = 'left'; }
    y += 21;
  };
  const line = (name, value = '', color = '#fff', valueColor = color) => {
    g.fillStyle = color; g.font = '12px system-ui';
    g.fillText(name, left, y, value ? right - left - 40 : right - left);
    if (value) { g.fillStyle = valueColor; g.textAlign = 'right'; g.fillText(value, right, y, 66); g.textAlign = 'left'; }
    y += 14;
  };
  const gap = () => { y -= 4; };
  title('Trigger', S.trig.mode);
  const slope = S.trig.type === 'Pulse width' ? '⊓' : { Rising: '↑', Falling: '↓', Either: '↕' }[S.trig.slope];
  line(`${slope} ${sourceNames[source]}${{ 'LF reject': ' LFR', 'HF reject': ' HFR' }[S.trig.coupling] ?? ''}`, source === 5 ? '' : si(S.trig.level, 'V'), source < 4 ? COLORS[source] : '#c5cbd4');
  gap();
  title('Acquire', S.acq.depth);
  line(S.acq.mode === 'Average' ? `Average ${S.acq.count}` : S.acq.mode);
  line(si(!S.run && capture ? capture.rate : sampleRate(), 'Sa/s'));
  gap();
  if (cur.on) {
    const { x: ax, y: ay } = cursorAxes();
    const color = cur.source === 4 ? MATH_COLOR : COLORS[cur.source];
    title(`Cursors ${cur.source === 4 ? 'Math' : `CH${cur.source + 1}`}`);
    if (inHz()) { line('X1', reading(cur.x[0], ax.unit), color); line('Y1', reading(cur.y[0], ay.unit), color); }
    line('ΔX', reading(cur.x[1] - cur.x[0], ax.unit), color);
    if (!inHz()) line('1/ΔX', si(1 / Math.abs(cur.x[1] - cur.x[0]), 'Hz'), color);
    line('ΔY', reading(cur.y[1] - cur.y[0], inHz() ? 'dB' : ay.unit), color);
    gap();
  }
  if (S.math.op !== 'Off') {
    const isFft = S.math.op === 'FFT';
    title('Math');
    line(isFft ? `FFT ${S.math.a + 1}` : S.math.op.replace('A', S.math.a + 1).replace('B', S.math.b + 1), isFft ? `${S.math.db} dB/` : `${si(S.math.scale, mathUnit())}/`, MATH_COLOR);
    if (noMath) line('Press Run', '', '#ffb25e');
    else if (isFft) line('Span', si(fftView().span, 'Hz'), MATH_COLOR);
    gap();
  }
  if (S.meas.list.length) {
    if (performance.now() - readAt > 250) {
      readAt = performance.now();
      readings = S.meas.list.map((m) => { offScreen = false; const value = measure(m.type, m.source, m.to); return { value, clipped: offScreen && !STEADY.includes(m.type) }; });
    }
    title('Measure');
    S.meas.list.forEach((m, i) => {
      const { value = NaN, clipped = false } = readings[i] ?? {};
      line(`${SHORT[m.type] ?? m.type} ${m.source + 1}${m.to === null ? '' : `→${m.to + 1}`}`, `${clipped ? '? ' : ''}${reading(value, MEASURES[m.type])}`, COLORS[m.source], clipped ? '#ff9d6b' : COLORS[m.source]);
    });
    if (readings.some((r) => r.clipped)) line('? Trace off screen', '', '#ff9d6b');
  }
}

/** The screen in words, for screen readers. */
function describe() {
  const { trig, cur } = S;
  const parts = [{ Stop: 'Stopped', Wait: 'Waiting for a trigger', Auto: 'Not triggered' }[state] ?? 'Triggered', `${si(S.tdiv, 's')} per division`];
  S.ch.forEach((ch, i) => { if (ch.on) parts.push(`Channel ${i + 1} at ${si(volts(i), 'V')} per division, ${ch.coupling} coupling, ${ch.ratio}x probe${ch.limit ? ', 20 MHz limit' : ''}${ch.invert ? ', inverted' : ''}`); });
  parts.push(`${trig.mode} trigger mode`, `Trigger on ${sourceNames[trig.source]}${trig.source === 5 ? '' : ` at ${si(trig.level, 'V')}`}`, `${si(!S.run && capture ? capture.rate : sampleRate(), 'Sa/s')}`);
  if (cur.on) { const axes = cursorAxes(); parts.push(`Cursor difference ${reading(cur.x[1] - cur.x[0], axes.x.unit)} and ${reading(cur.y[1] - cur.y[0], axes.y.unit)}`); }
  S.meas.list.forEach((m, i) => { if (readings[i]) parts.push(`${m.type} of channel ${m.source + 1}${m.to === null ? '' : ` to channel ${m.to + 1}`} is ${reading(readings[i].value, MEASURES[m.type])}${readings[i].clipped ? ', but the trace runs off the screen' : ''}`); });
  const text = `${parts.join('. ')}.`;
  if ($('screen-text').textContent !== text) $('screen-text').textContent = text;
}

let describedAt = 0;
let drawnAt = 0;
function frame(time) {
  requestAnimationFrame(frame);
  if (time - drawnAt < (matchMedia('(prefers-reduced-motion: reduce)').matches ? 250 : 31)) return;
  drawnAt = time;
  acquire();
  draw();
  if (time - describedAt > 1000) { describedAt = time; describe(); }
}
