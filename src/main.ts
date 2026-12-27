import './style.css';
import './instrument.css';
import { startBench } from './bench/bench';
import type { Bench } from './bench/bench';
import { drawMystery } from './bench/mystery';
import { buildBench } from './panel/bench';
import { buildChallenge } from './panel/challenge';
import { $, refresh, toast, watch } from './panel/dom';
import { buildGenerator } from './panel/generator';
import { History } from './panel/history';
import { setKnobScale } from './panel/knob';
import { LAYOUTS } from './panel/layout';
import { setLevel } from './panel/level';
import { buildMenus } from './panel/menus';
import { buildPanel } from './panel/panel';
import { describe, draw } from './panel/screen';
import { coarse, snapshot } from './panel/state';
import type { PanelState, Setup } from './panel/state';
import { buildUndo } from './panel/undo';
import type { NoSignal } from './scope/autoscale';
import type { Trace } from './scope/record';
import type { Command, Frame } from './scope/scope';
import { defaults } from './scope/settings';
import type { Settings } from './scope/settings';
import type { Request } from './scope/worker';

/** For the start and for Default Setup. The generator fills half of the screen once a probe touches it. The ratios match the probes, which start at 10x. */
function startSettings(): Settings {
  const settings = defaults();
  settings.channels.forEach((channel, i) => Object.assign(channel, { scale: i ? 0.1 : 0.05, ratio: 10 }));
  settings.trigger.ext = 10;
  return settings;
}

/** Every visit and every reset bring new mystery signals. */
const freshBench = () => startBench(drawMystery(Math.random));
const bench = freshBench();
const state: PanelState = { settings: startSettings(), mode: 'run', selected: 0, menu: 0, fine: coarse(), levelShown: false, rate: 1e8 };

// ---------------------------------------------------------------- Scope worker

const worker = new Worker(new URL('./scope/worker.ts', import.meta.url), { type: 'module' });
let commands: Command[] = [];
let dirty = true;
let waiting = false;
let frame: Frame | null = null;
let traces: Trace[] = [];
let zoom: Trace[] | null = null;
let stale = true;
const history = new History();

const changed = () => { dirty = true; };
const press = (command: Command) => {
  commands.push(command);
  // Show the new lamp at once. The scope confirms it with the next frame.
  if (command === 'run' || command === 'stop' || command === 'single') state.mode = command;
};

worker.addEventListener('message', ({ data }: MessageEvent<Frame>) => {
  waiting = false;
  // Draw again only for something new.
  const look = (each: Frame | null) => each && JSON.stringify([each.state, each.rate, each.readings, each.mathless]);
  stale ||= Boolean(data.traces) || look(data) !== look(frame);
  frame = data;
  if (data.traces) {
    ({ traces, zoom } = { traces: data.traces, zoom: data.zoom });
    history.add(traces, zoom, density());
  }
  if (data.middle !== undefined) { setLevel(state, data.middle); changed(); refresh(); }
  if (state.mode !== data.mode && !commands.length) { state.mode = data.mode; refresh(); }
  if (state.rate !== data.rate) { state.rate = data.rate; refresh(); }
  if (data.scaled !== undefined) finishAutoScale(data.scaled);
});
worker.addEventListener('error', () => { $('failure').hidden = false; });

function ask(): void {
  // Nothing moves on a stopped scope until a control does.
  if (waiting || (frame?.mode === 'stop' && !dirty && !commands.length)) return;
  waiting = true;
  const request: Request = { commands, ...(dirty ? { change: { settings: state.settings, bench } } : {}) };
  if (dirty || commands.includes('clear')) history.expect(state.settings, commands.includes('clear'));
  worker.postMessage(request);
  commands = [];
  dirty = false;
}

// ---------------------------------------------------------------- Setups

const { open: openMenu, toggleMath } = buildMenus(state, changed, { isDark, setDark, clear: () => press('clear'), reset });

const offerUndo = buildUndo(state, bench, ({ bench: before, ...saved }) => {
  Object.assign(state, saved);
  if (before) setBench(before);
  openMenu(saved.menu);
  commands.push('restore');
  changed();
  refresh();
});

let beforeScale: Setup | null = null;
function autoScale(): void {
  beforeScale ??= snapshot(state);
  commands.push('scale');
}
/** The scope looks for signals, so the new settings arrive with its next frame. */
function finishAutoScale(scaled: Settings | NoSignal[]): void {
  const saved = beforeScale;
  beforeScale = null;
  if (Array.isArray(scaled) || !saved) {
    // An open tip only picks up hum, so its channel does not count.
    const reason = Array.isArray(scaled) ? scaled.find((each, i) => each !== 'none' && bench.probes[i]!.tip !== null) : undefined;
    toast(reason ? `Signal is too ${reason} for Auto Scale. Use the volts knob` : 'No signals found');
    return;
  }
  const { source } = scaled.trigger;
  Object.assign(state, { settings: scaled, mode: 'run', selected: source, fine: coarse() });
  openMenu(source);
  changed();
  offerUndo('Auto Scale', saved);
  refresh();
}

function defaultSetup(): void {
  const saved = snapshot(state);
  Object.assign(state, { settings: startSettings(), mode: 'run', selected: 0, fine: coarse() });
  openMenu(0);
  commands.push('reset');
  changed();
  offerUndo('Default Setup', saved);
}

const benchView = buildBench(bench, changed);
const coarseGenerator = buildGenerator(bench.generator, changed);
/** Presses only count up, or an undo would press the button again. */
function setBench({ generator, board, probes, shorted, mystery }: Omit<Bench, 'presses' | 'held' | 'unknowns'>): void {
  Object.assign(bench.generator, generator);
  Object.assign(bench, { board, probes, shorted, mystery });
  coarseGenerator();
  benchView.settle();
}
const restartChallenge = buildChallenge({
  begin: (start) => {
    bench.unknowns = start?.task.unknowns ?? {};
    if (start) {
      benchView.show(start.challenge.board);
      start.task.prepare?.(bench, state.settings);
      if (start.task.prepare) commands.push('run');
    } else {
      // The first steps start with every probe at rest.
      benchView.show('Filter');
      for (const probe of bench.probes) Object.assign(probe, { tip: null, clip: null });
      benchView.settle();
    }
    changed();
    refresh();
  },
  reveal: () => { delete bench.unknowns.screw; refresh(); },
  context: () => ({ bench, fronts: state.settings.channels, rate: state.rate, holdoff: state.settings.trigger.holdoff }),
});
function reset(): void {
  const saved: Setup = { ...snapshot(state), bench: structuredClone(bench) };
  setBench(freshBench());
  Object.assign(state, { settings: startSettings(), mode: 'run', selected: 0, fine: coarse() });
  openMenu(0);
  restartChallenge();
  commands.push('reset');
  changed();
  offerUndo('Reset', saved);
}

// ---------------------------------------------------------------- Page

let scale = 1;
/** Canvas pixels for each unit of the panel. */
const density = () => Math.min(3, Math.max(1, (devicePixelRatio || 1) * scale));
const root = document.documentElement;

/** Use the layout that gives larger controls. Prefer the tall one when they are close. */
function fit(): void {
  const box = $('fit').getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const scaleFor = ({ w, h }: { w: number; h: number }, width: number, height: number) => Math.min((width - 12) / w, (height - 12) / h, 2);
  const [tall, wide] = [scaleFor(LAYOUTS.tall, clientWidth, clientHeight), scaleFor(LAYOUTS.wide, clientWidth, clientHeight)];
  const name = wide > tall * 1.06 ? 'wide' : 'tall';
  document.body.classList.toggle('small', Math.max(tall, wide) < 0.85);
  const { w, h, out } = LAYOUTS[name];
  scale = scaleFor(LAYOUTS[name], box.width, box.height);
  setKnobScale(scale);
  $('stage').className = name;
  $('bench').setAttribute('viewBox', `0 0 ${w - out} ${h}`);
  Object.assign($('bench').style, { width: `${w - out}px`, height: `${h}px` });
  benchView.arrange(name);
  Object.assign($('stage').style, {
    width: `${w - out}px`, height: `${h}px`,
    transform: `translate(${(box.width - w * scale) / 2 + out * scale}px, ${(box.height - h * scale) / 2}px) scale(${scale})`,
  });
  stale = true;
}

// The page follows the system theme until the Utility menu picks the other one.
const THEME = 'scope-sim-theme';
try { root.dataset.theme = localStorage.getItem(THEME) ?? 'system'; } catch { /* Storage can be off. */ }
const systemDark = matchMedia('(prefers-color-scheme: dark)');
systemDark.addEventListener('change', refresh);
function isDark(): boolean {
  return root.dataset.theme === 'system' ? systemDark.matches : root.dataset.theme === 'dark';
}
function setDark(dark: boolean): void {
  root.dataset.theme = dark === systemDark.matches ? 'system' : dark ? 'dark' : 'light';
  try { localStorage.setItem(THEME, root.dataset.theme); } catch { /* Storage can be off. */ }
}

buildPanel(state, { changed, press, open: openMenu, toggleMath, autoScale, defaultSetup });
watch(() => { stale = true; });
new ResizeObserver(fit).observe($('fit'));
fit();
refresh();

const canvas = $<HTMLCanvasElement>('screen');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let askedAt = 0;
let describedAt = 0;
let levelShown = false;
function tick(time: number): void {
  requestAnimationFrame(tick);
  if (time - askedAt >= (calm.matches && !dirty && !commands.length ? 250 : 31)) { askedAt = time; ask(); }
  if (!frame) return;
  if (stale || levelShown !== state.levelShown) {
    draw(canvas, density(), { settings: state.settings, frame, traces, zoom, history: history.picture, selected: state.selected, menu: state.menu, levelShown: state.levelShown });
    stale = false;
    levelShown = state.levelShown;
  }
  if (time - describedAt > 1000) {
    describedAt = time;
    const text = describe(state.settings, frame);
    if ($('screen-text').textContent !== text) $('screen-text').textContent = text;
  }
}
requestAnimationFrame(tick);
