import { clamp, reading, si } from '../number';
import { MEASURES } from '../scope/measure';
import type { MeasureType } from '../scope/measure';
import type { Trace } from '../scope/record';
import type { Frame, State } from '../scope/scope';
import type { Settings } from '../scope/settings';
import { spanOf } from '../scope/spectrum';
import { cursorAxes, difference, inHertz, mathUnit } from './cursors';
import { shownLevel } from './level';
import { menuName } from './state';
import type { Menu } from './state';

export const COLORS = ['#ffd83d', '#55e070', '#55aeff', '#ff76ad', '#c5cbd4'] as const;
export const SOURCES = ['CH1', 'CH2', 'CH3', 'CH4', 'EXT', 'Line'] as const;
const MATH_COLOR = '#c9a2ff';
const TRIGGER_COLOR = '#ffb25e';
/** No channel, trigger or math color, so a cursor never passes for one of them. */
const CURSOR_COLOR = '#f2f5f8';
/** Brightness of the channels behind a spectrum. */
const BEHIND = 0.45;
/** Brightness of the old traces that Persistence keeps. */
const KEPT = 0.5;
const DOUBT_COLOR = '#ff9d6b';
/** Short names for the side bar. */
const SHORT: Partial<Record<MeasureType, string>> = {
  'Peak to peak': 'Pk‑Pk', Maximum: 'Max', Minimum: 'Min', Amplitude: 'Ampl', 'DC RMS': 'RMS', Overshoot: 'Over', Frequency: 'Freq', 'Duty cycle': 'Duty', 'Rise time': 'Rise', 'Fall time': 'Fall',
};

const LABEL = '11.500px system-ui';
const SCREEN = { w: 500, h: 337 };
const GRID = { x: 20, y: 30, w: 356, h: 293 };
const STATE_COLORS: Record<State, string> = { Stop: '#ff8b80', Wait: '#ffd83d', Auto: '#ffd83d', Triggered: '#6fe58a' };

const toY = (divisions: number) => GRID.y + GRID.h / 2 - divisions * (GRID.h / 8);

export interface Picture {
  settings: Settings;
  frame: Frame;
  traces: Trace[];
  /** The old traces that Persistence keeps. */
  history: HTMLCanvasElement | null;
  /** The channel on top. */
  selected: number;
  menu: Menu;
  /** Whether to draw the trigger level across the screen. */
  levelShown: boolean;
}

/** Volts per division as the learner reads it. */
export const shownVolts = ({ channels }: Settings, i: number): number => channels[i]!.scale * channels[i]!.ratio;

const colorOf = ({ channel }: Trace) => (channel === 4 ? MATH_COLOR : COLORS[channel]!);

/** Draw traces over the ones that a canvas already holds. A new size keeps them. */
export function addTraces(canvas: HTMLCanvasElement, density: number, traces: Trace[]): void {
  const [width, height] = [Math.round(SCREEN.w * density), Math.round(SCREEN.h * density)];
  const g = canvas.getContext('2d')!;
  if (canvas.width !== width || canvas.height !== height) {
    const old = canvas.width && canvas.height ? Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }) : null;
    old?.getContext('2d')!.drawImage(canvas, 0, 0);
    Object.assign(canvas, { width, height });
    if (old) g.drawImage(old, 0, 0, width, height);
  }
  g.setTransform(density, 0, 0, density, 0, 0);
  g.lineJoin = 'round';
  g.lineWidth = 1.2;
  for (const trace of traces) {
    g.strokeStyle = colorOf(trace);
    // Halos would pile up into a thick band.
    outline(g, trace);
    g.stroke();
  }
}

export function draw(canvas: HTMLCanvasElement, density: number, { settings, frame, traces, history, selected, menu, levelShown }: Picture): void {
  const [width, height] = [Math.round(SCREEN.w * density), Math.round(SCREEN.h * density)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const g = canvas.getContext('2d')!;
  const { channels, trigger, tdiv, delay, math, display } = settings;
  g.setTransform(density, 0, 0, density, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = '#000';
  g.fillRect(0, 0, SCREEN.w, SCREEN.h);
  drawGrid(g, display.grid / 50);

  g.save();
  g.beginPath();
  g.rect(GRID.x, GRID.y, GRID.w, GRID.h);
  g.clip();
  if (history) {
    g.globalAlpha = (display.trace / 100) * KEPT;
    g.drawImage(history, 0, 0, SCREEN.w, SCREEN.h);
  }
  g.lineJoin = 'round';
  const layer = ({ channel }: Trace) => (channel === 4 ? 2 : Number(channel === selected));
  for (const trace of [...traces].sort((a, b) => layer(a) - layer(b))) {
    g.strokeStyle = colorOf(trace);
    drawTrace(g, trace, (display.trace / 100) * (frame.sweeps > 1 && trace.channel < 4 ? 0.62 : 1) * (math.op === 'FFT' && trace.channel < 4 ? BEHIND : 1));
  }
  g.globalAlpha = 1;
  if (math.op === 'FFT' && !frame.mathless) labelSpectrum(g, settings, frame.rate);
  drawCursors(g, settings, frame.rate);
  const source = channels[trigger.source];
  const triggerY = source ? toY(trigger.level / source.scale + source.pos) : 0;
  if (levelShown && source) {
    g.strokeStyle = TRIGGER_COLOR;
    g.lineWidth = 1.2;
    g.setLineDash([5, 4]);
    g.beginPath(); g.moveTo(GRID.x, triggerY); g.lineTo(GRID.x + GRID.w, triggerY); g.stroke();
    g.setLineDash([]);
  }
  g.restore();

  // Markers for 0 V of each channel, the trigger time and the trigger level
  g.font = '700 10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const marks = channels.map(({ on, pos }, i) => ({ on, pos, name: String(i + 1), color: COLORS[i]! as string }));
  marks.push({ on: math.op !== 'Off' && math.op !== 'FFT' && !frame.mathless, pos: math.pos, name: 'M', color: MATH_COLOR });
  marks.forEach(({ on, pos, name, color }) => {
    if (!on) return;
    const y = clamp(toY(pos), GRID.y, GRID.y + GRID.h);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(2, y - 6); g.lineTo(12, y - 6); g.lineTo(18, y); g.lineTo(12, y + 6); g.lineTo(2, y + 6); g.fill();
    g.fillStyle = '#000';
    g.fillText(name, 8, y + 0.5);
  });
  g.fillStyle = TRIGGER_COLOR;
  const mark = clamp(GRID.x + (0.5 - delay / (10 * tdiv)) * GRID.w, GRID.x, GRID.x + GRID.w);
  g.beginPath(); g.moveTo(mark - 5, GRID.y - 1); g.lineTo(mark + 5, GRID.y - 1); g.lineTo(mark, GRID.y + 7); g.fill();
  if (source?.on) {
    const y = clamp(triggerY, GRID.y, GRID.y + GRID.h);
    const edge = GRID.x + GRID.w;
    g.beginPath(); g.moveTo(edge + 9.5, y - 6); g.lineTo(edge + 4, y - 6); g.lineTo(edge, y); g.lineTo(edge + 4, y + 6); g.lineTo(edge + 9.5, y + 6); g.fill();
    g.fillStyle = '#000'; g.font = '700 9px system-ui';
    g.fillText('T', edge + 5.5, y + 0.5);
  }

  drawTopBand(g, settings, frame.state, menu);
  drawHeading(g, settings, menu);
  drawSideBar(g, settings, frame);
}

function drawGrid(g: CanvasRenderingContext2D, brightness: number): void {
  const middle = GRID.x + GRID.w / 2;
  const lines = (alpha: number, path: () => void) => { g.strokeStyle = `rgba(165,180,200,${alpha * brightness})`; g.beginPath(); path(); g.stroke(); };
  g.lineWidth = 1;
  lines(0.42, () => {
    for (let i = 0; i <= 10; i++) { const x = GRID.x + (i * GRID.w) / 10; g.moveTo(x, GRID.y); g.lineTo(x, GRID.y + GRID.h); }
    for (let i = 0; i <= 8; i++) { const y = GRID.y + (i * GRID.h) / 8; g.moveTo(GRID.x, y); g.lineTo(GRID.x + GRID.w, y); }
  });
  lines(0.7, () => {
    g.rect(GRID.x, GRID.y, GRID.w, GRID.h);
    g.moveTo(GRID.x, toY(0)); g.lineTo(GRID.x + GRID.w, toY(0)); g.moveTo(middle, GRID.y); g.lineTo(middle, GRID.y + GRID.h);
    for (let i = 0; i <= 50; i++) { const x = GRID.x + (i * GRID.w) / 50; g.moveTo(x, toY(0) - 2.5); g.lineTo(x, toY(0) + 2.5); }
    for (let i = 0; i <= 40; i++) { const y = GRID.y + (i * GRID.h) / 40; g.moveTo(middle - 2.5, y); g.lineTo(middle + 2.5, y); }
  });
}

function outline(g: CanvasRenderingContext2D, { from, step, low, high }: Trace): void {
  g.beginPath();
  for (let i = 0; i < low.length; i++) {
    const x = GRID.x + (from + i * step) * GRID.w;
    const y = toY(clamp(low[i]!, -4.1, 4.1));
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
    if (high) g.lineTo(x, toY(clamp(high[i]!, -4.1, 4.1)));
  }
}

function drawTrace(g: CanvasRenderingContext2D, trace: Trace, alpha: number): void {
  outline(g, trace);
  // A soft halo, like phosphor behind glass
  g.globalAlpha = alpha * 0.16; g.lineWidth = 4;
  g.stroke();
  g.globalAlpha = alpha; g.lineWidth = 1.2;
  g.stroke();
}

/** A small label on dark ground, so it stays legible over a trace. */
function plate(g: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  const ink = g.fillStyle;
  const { width } = g.measureText(text);
  g.fillStyle = 'rgba(5,7,10,0.75)';
  g.fillRect(g.textAlign === 'right' ? x - width - 2 : x - 2, g.textBaseline === 'middle' ? y - 7.5 : y - 11, width + 4, 14.5);
  g.fillStyle = ink;
  g.fillText(text, x, y);
}

/** The time and voltage readouts do not apply to a spectrum, so its edges carry their own. */
function labelSpectrum(g: CanvasRenderingContext2D, { math }: Settings, rate: number): void {
  const { low, high } = spanOf(math, rate);
  g.fillStyle = MATH_COLOR; g.font = LABEL; g.textBaseline = 'middle';
  g.textAlign = 'left';
  plate(g, reading(math.top, 'dBV'), GRID.x + 4, GRID.y + 9);
  plate(g, si(low, 'Hz'), GRID.x + 4, GRID.y + GRID.h - 8);
  g.textAlign = 'right';
  plate(g, si(high, 'Hz'), GRID.x + GRID.w - 4, GRID.y + GRID.h - 8);
}

function drawCursors(g: CanvasRenderingContext2D, settings: Settings, rate: number): void {
  const { on, x, y } = settings.cursors;
  if (!on) return;
  const axes = cursorAxes(settings, rate);
  g.strokeStyle = g.fillStyle = CURSOR_COLOR;
  g.lineWidth = 1.2;
  g.font = LABEL; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const line = (i: number, x1: number, y1: number, x2: number, y2: number) => {
    // The second cursor of each pair has shorter dashes.
    g.setLineDash(i ? [2, 3] : [6, 3]);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  };
  x.forEach((value, i) => {
    const at = GRID.x + (axes.x.place(value) / 10 + 0.5) * GRID.w;
    line(i, at, GRID.y, at, GRID.y + GRID.h);
    plate(g, `X${i + 1}`, at + 3, GRID.y + 22);
  });
  y.forEach((value, i) => {
    const at = toY(axes.y.place(value));
    line(i, GRID.x, at, GRID.x + GRID.w, at);
    plate(g, `Y${i + 1}`, GRID.x + GRID.w - 18, at - 4);
  });
  g.setLineDash([]);
}

/** The name of the open menu, above its softkeys. */
function drawHeading(g: CanvasRenderingContext2D, { channels }: Settings, menu: Menu): void {
  g.fillStyle = typeof menu === 'number' ? COLORS[menu]! : '#cfd6df';
  g.font = '600 11px system-ui';
  const heading = `${menuName(menu)}${typeof menu === 'number' && !channels[menu]!.on ? ', off' : ''}`;
  g.fillText(heading, 2, 330.5);
  const { width } = g.measureText(heading);
  g.globalAlpha = 0.45;
  g.fillRect(width + 8, 330, 490 - width, 1);
  g.globalAlpha = 1;
}

function drawTopBand(g: CanvasRenderingContext2D, settings: Settings, state: State, menu: Menu): void {
  const small = LABEL;
  const bold = '600 12.500px system-ui';
  g.textAlign = 'left';
  settings.channels.forEach(({ on, coupling, ratio, limit, invert }, i) => {
    const x = 1 + i * 73;
    if (i === menu) {
      g.beginPath(); g.roundRect(x, 1, 71, 27, 4);
      g.globalAlpha = 0.2; g.fillStyle = COLORS[i]!; g.fill();
      g.globalAlpha = 1; g.strokeStyle = COLORS[i]!; g.lineWidth = 1; g.stroke();
    }
    g.fillStyle = on ? COLORS[i]! : '#262b32';
    g.beginPath(); g.roundRect(x + 2, 2.5, 13, 13, 3); g.fill();
    g.font = bold;
    g.fillStyle = on ? '#000' : '#8a94a1';
    g.fillText(String(i + 1), x + 5, 9.5);
    g.fillStyle = on ? COLORS[i]! : '#8a94a1';
    if (on) g.fillText(`${si(shownVolts(settings, i), 'V')}/`, x + 18, 9.5, 51);
    g.font = small;
    if (!on) { g.fillText('Off', x + 3, 22); return; }
    // The ratio stands out, because a wrong one is the most common mistake.
    let at = x + 3;
    for (const [text, ink] of [[coupling, COLORS[i]!], [`${ratio}x`, '#fff'], [limit ? 'B' : '', COLORS[i]!], [invert ? 'Inv' : '', COLORS[i]!]] as const) {
      if (!text) continue;
      g.fillStyle = ink;
      g.fillText(text, at, 22);
      at += g.measureText(text).width + 3.5;
    }
  });
  g.fillStyle = '#fff'; g.font = bold;
  g.fillText(`${si(settings.tdiv, 's')}/`, 298, 9.5, 58);
  g.fillText(si(settings.delay, 's'), 362, 9.5, 66);
  g.fillStyle = '#a3adb9'; g.font = small;
  g.fillText('Time', 298, 22);
  g.fillText('Delay', 362, 22);
  g.textAlign = 'right';
  g.fillText('Trigger', 497, 22);
  g.fillStyle = STATE_COLORS[state]; g.font = bold;
  g.fillText(state, 497, 9.5);
  g.textAlign = 'left';
}

interface Row {
  kind: 'title' | 'line';
  name: string;
  value: string;
  color: string;
  valueColor: string;
}
const HEIGHT = { title: 21, line: 14, gap: 4 };

function drawSideBar(g: CanvasRenderingContext2D, settings: Settings, { rate, readings, mathless }: Frame): void {
  const { trigger, memory, acquire, cursors, math, measures } = settings;
  const rows: Row[] = [];
  const title = (name: string, value = '') => { rows.push({ kind: 'title', name, value, color: '#b3bdc9', valueColor: '#fff' }); };
  const line = (name: string, value = '', color: string = '#fff', valueColor = color) => { rows.push({ kind: 'line', name, value, color, valueColor }); };

  title('Trigger', trigger.mode);
  const pulse = trigger.type === 'Pulse width';
  const mark = pulse ? { Positive: '⊓', Negative: '⊔' }[trigger.polarity] : { Rising: '↑', Falling: '↓', Either: '↕' }[trigger.slope];
  const filter = trigger.source === 5 ? '' : { DC: '', 'LF reject': ' LFR', 'HF reject': ' HFR' }[trigger.coupling];
  const color = COLORS[trigger.source] ?? COLORS[4];
  line(`${mark} ${SOURCES[trigger.source]}${filter}`, trigger.source === 5 ? '' : si(shownLevel(settings), 'V'), color);
  if (pulse) line('Width', `${trigger.when === 'Shorter' ? '<' : '>'} ${si(trigger.width, 's')}`, color);
  title('Acquire', `${memory / 1000}k`);
  line(acquire.mode === 'Average' ? `Average ${acquire.count}` : acquire.mode);
  line(si(rate, 'Sa/s'));
  if (cursors.on) {
    const { x: across, y: up } = cursorAxes(settings, rate);
    const own = cursors.source === 4 ? MATH_COLOR : COLORS[cursors.source]!;
    const spectral = inHertz(settings);
    title(`Cursors ${cursors.source === 4 ? 'Math' : SOURCES[cursors.source]}`);
    if (spectral) {
      line('X1', reading(cursors.x[0], across.unit), own);
      line('Y1', reading(cursors.y[0], up.unit), own);
    }
    line('ΔX', reading(difference(settings, rate, 'x'), across.unit), own);
    if (!spectral) line('1/ΔX', si(1 / Math.abs(difference(settings, rate, 'x')), 'Hz'), own);
    line('ΔY', reading(difference(settings, rate, 'y'), spectral ? 'dB' : up.unit), own);
  }
  if (math.op !== 'Off') {
    const fft = math.op === 'FFT';
    title('Math');
    line(fft ? `FFT ${math.a + 1}` : math.op.replace('A', String(math.a + 1)).replace('B', String(math.b + 1)), fft ? `${math.db} dB/` : `${si(math.scale, mathUnit(settings))}/`, MATH_COLOR);
    if (mathless) line('Press Run', '', DOUBT_COLOR);
    else if (fft) line('Span', si(spanOf(math, rate).span, 'Hz'), MATH_COLOR);
  }
  if (measures.length) {
    title('Measure');
    measures.forEach(({ type, source, to }, i) => {
      const { value = NaN, clipped = false, limited = false } = readings[i] ?? {};
      const own = COLORS[source]!;
      line(`${SHORT[type] ?? type} ${source + 1}${to === null ? '' : `→${to + 1}`}`, `${clipped ? '? ' : ''}${limited ? '< ' : ''}${reading(value, MEASURES[type])}`, own, clipped ? DOUBT_COLOR : own);
    });
    if (readings.some(({ clipped }) => clipped)) line('? Trace off screen', '', DOUBT_COLOR);
  }

  // Everything at once needs slightly tighter lines to fit beside the grid.
  const height = rows.reduce((total, { kind }, i) => total + HEIGHT[kind] - (kind === 'title' && i ? HEIGHT.gap : 0), 0);
  const squeeze = Math.min(1, GRID.h / height);
  const [left, right] = [390, 497];
  let y = GRID.y;
  rows.forEach(({ kind, name, value, color, valueColor }, i) => {
    const heading = kind === 'title';
    if (heading) {
      if (i) y -= HEIGHT.gap * squeeze;
      g.fillStyle = '#20262e'; g.fillRect(left - 4, y, right - left + 7, 14 * squeeze);
    }
    const middle = heading ? y + 7.5 * squeeze : y;
    g.font = heading ? '600 11px system-ui' : '12px system-ui';
    g.fillStyle = color;
    g.fillText(name, left, middle, value ? right - left - 40 : right - left);
    if (value) { g.fillStyle = valueColor; g.textAlign = 'right'; g.fillText(value, right, middle, 66); g.textAlign = 'left'; }
    y += HEIGHT[kind] * squeeze;
  });
}

/** The screen in words, for screen readers. */
export function describe(settings: Settings, { state, rate, readings }: Frame): string {
  const { channels, trigger, tdiv, cursors, measures, display } = settings;
  const parts = [{ Stop: 'Stopped', Wait: 'Waiting for a trigger', Auto: 'Not triggered', Triggered: 'Triggered' }[state], `${si(tdiv, 's')} per division`];
  channels.forEach(({ on, coupling, ratio, limit, invert }, i) => {
    if (on) parts.push(`Channel ${i + 1} at ${si(shownVolts(settings, i), 'V')} per division, ${coupling} coupling, ${ratio}x probe${limit ? ', 20 MHz limit' : ''}${invert ? ', inverted' : ''}`);
  });
  parts.push(`${trigger.mode} trigger mode`, `Trigger on ${trigger.type === 'Edge' ? '' : `${trigger.polarity.toLowerCase()} pulses ${trigger.when === 'Shorter' ? 'shorter' : 'longer'} than ${si(trigger.width, 's')} on `}${SOURCES[trigger.source]}${trigger.source === 5 ? '' : ` at ${si(shownLevel(settings), 'V')}`}${trigger.source === 5 || trigger.coupling === 'DC' ? '' : ` with ${trigger.coupling}`}`, si(rate, 'Sa/s'));
  if (display.persist) parts.push('Old traces stay on the screen');
  if (cursors.on) {
    const { x, y } = cursorAxes(settings, rate);
    parts.push(`Cursor difference ${reading(difference(settings, rate, 'x'), x.unit)} and ${reading(difference(settings, rate, 'y'), inHertz(settings) ? 'dB' : y.unit)}`);
  }
  measures.forEach(({ type, source, to }, i) => {
    const found = readings[i];
    if (!found) return;
    const value = Number.isFinite(found.value) ? `is ${found.limited ? 'below ' : ''}${reading(found.value, MEASURES[type])}` : 'has no reading';
    parts.push(`${type} of channel ${source + 1}${to === null ? '' : ` to channel ${to + 1}`} ${value}${found.clipped ? ', but the trace runs off the screen' : ''}`);
  });
  return `${parts.join('. ')}.`;
}
