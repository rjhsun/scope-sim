import './style.css';
import './instrument.css';
import { startBench } from './bench/bench';
import type { Bench } from './bench/bench';
import { buildBench } from './panel/bench';
import { buildChallenge } from './panel/challenge';
import { $, refresh, toast, watch } from './panel/dom';
import { buildGenerator } from './panel/generator';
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

/** The first look at the screen shows a steady sine. Every probe starts at 10x. */
function startSettings(): Settings {
  const settings = defaults();
  settings.channels.forEach((channel, i) => Object.assign(channel, { scale: i ? 0.1 : 0.05, ratio: 10 }));
  settings.trigger.ext = 10;
  return settings;
}

const bench = startBench();
const state: PanelState = { settings: startSettings(), mode: 'run', selected: 0, menu: 0, fine: coarse(), levelShown: false, rate: 1e8 };

// ---------------------------------------------------------------- Scope worker

const worker = new Worker(new URL('./scope/worker.ts', import.meta.url), { type: 'module' });
let commands: Command[] = [];
let dirty = true;
let waiting = false;
let frame: Frame | null = null;
let traces: Trace[] = [];
let stale = true;

const changed = () => { dirty = true; };
const press = (command: Command) => {
  commands.push(command);
  // Show the new lamp at once. The scope confirms it with the next frame.
  if (command === 'run' || command === 'stop' || command === 'single') state.mode = command;
};

worker.addEventListener('message', ({ data }: MessageEvent<Frame>) => {
  waiting = false;
  frame = data;
  if (data.traces) traces = data.traces;
  if (data.middle !== undefined) { setLevel(state, data.middle); changed(); refresh(); }
  if (state.mode !== data.mode && !commands.length) { state.mode = data.mode; refresh(); }
  if (state.rate !== data.rate) { state.rate = data.rate; refresh(); }
  if (data.scaled !== undefined) finishAutoScale(data.scaled);
  stale = true;
});
worker.addEventListener('error', () => { $('failure').hidden = false; });

function ask(): void {
  if (waiting) return;
  waiting = true;
  const request: Request = { commands, ...(dirty ? { change: { settings: state.settings, bench } } : {}) };
  worker.postMessage(request);
  commands = [];
  dirty = false;
}

// ---------------------------------------------------------------- Setups

const openMenu = buildMenus(state, changed);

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
  Object.assign(state, { settings: defaults(), mode: 'run', selected: 0, fine: coarse() });
  openMenu(0);
  commands.push('reset');
  changed();
  offerUndo('Default Setup', saved);
}

const benchView = buildBench(bench, changed);
const coarseGenerator = buildGenerator(bench.generator, changed);
/** Presses only count up, or an undo would press the button again. */
function setBench({ generator, board, probes, shorted }: Omit<Bench, 'presses' | 'held' | 'unknowns'>): void {
  Object.assign(bench.generator, generator);
  Object.assign(bench, { board, probes, shorted });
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
      // The first steps start with probe 1 on the generator.
      benchView.show('Filter');
      Object.assign(bench.probes[0]!, { tip: 'f-in', clip: 'f-g1', spring: false });
    }
    changed();
    refresh();
  },
  context: () => ({ bench, fronts: state.settings.channels, rate: state.rate }),
});
function resetBench(): void {
  const saved: Setup = { ...snapshot(state), bench: structuredClone(bench) };
  setBench(startBench());
  Object.assign(state, { settings: startSettings(), mode: 'run', selected: 0, fine: coarse() });
  openMenu(0);
  restartChallenge();
  commands.push('reset');
  changed();
  offerUndo('Reset Bench', saved);
}

// ---------------------------------------------------------------- Page

let scale = 1;
const root = document.documentElement;

/** Use the layout that gives larger controls. Prefer the tall one when they are close. */
function fit(): void {
  const box = $('fit').getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const scaleFor = ({ w, h }: { w: number; h: number }, width: number, height: number) => Math.min((width - 12) / w, (height - 12) / h, 2);
  const [tall, wide] = [scaleFor(LAYOUTS.tall, clientWidth, clientHeight), scaleFor(LAYOUTS.wide, clientWidth, clientHeight)];
  const name = wide > tall * 1.06 ? 'wide' : 'tall';
  document.body.classList.toggle('small', Math.max(tall, wide) < 0.85);
  const { w, h } = LAYOUTS[name];
  scale = scaleFor(LAYOUTS[name], box.width, box.height);
  setKnobScale(scale);
  root.style.setProperty('--zoom', String(Math.max(1, scale)));
  $('stage').className = name;
  $('bench').setAttribute('viewBox', `0 0 ${w} ${h}`);
  Object.assign($('bench').style, { width: `${w}px`, height: `${h}px` });
  benchView.arrange(name);
  Object.assign($('stage').style, {
    width: `${w}px`, height: `${h}px`,
    transform: `translate(${(box.width - w * scale) / 2}px, ${(box.height - h * scale) / 2}px) scale(${scale})`,
  });
  stale = true;
}

// The page follows the system theme until the key picks the other one.
const THEME = 'scope-sim-theme';
try { root.dataset.theme = localStorage.getItem(THEME) ?? 'system'; } catch { /* Storage can be off. */ }
function switchTheme(): void {
  const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const now = root.dataset.theme === 'system' ? system : root.dataset.theme;
  const next = now === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next === system ? 'system' : next;
  try { localStorage.setItem(THEME, root.dataset.theme); } catch { /* Storage can be off. */ }
}

buildPanel(state, { changed, press, open: openMenu, autoScale, defaultSetup, resetBench, theme: switchTheme, help: () => $<HTMLDialogElement>('help').showModal() });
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
    draw(canvas, Math.min(3, Math.max(1, (devicePixelRatio || 1) * scale)), { settings: state.settings, frame, traces, selected: state.selected, menu: state.menu, levelShown: state.levelShown });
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
