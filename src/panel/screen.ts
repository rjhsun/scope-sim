import { clamp, reading, si } from '../number';
import { MEASURES } from '../scope/measure';
import type { MeasureType } from '../scope/measure';
import type { Trace } from '../scope/record';
import type { Frame, State } from '../scope/scope';
import { detail } from '../scope/settings';
import type { Settings } from '../scope/settings';
import { spanOf } from '../scope/spectrum';
import { cursorAxes, difference, inHertz, mathUnit } from './cursors';
import { shownLevel } from './level';
import { menuName } from './state';
import type { Menu } from './state';

export const COLORS = ['#ffd83d', '#55e070', '#55aeff', '#ff76ad', '#c5cbd4'] as const;
export const SOURCES = ['CH1', 'CH2', 'CH3', 'CH4', 'EXT', 'Line'] as const;
export const MATH_COLOR = '#c9a2ff';
const TRIGGER_COLOR = '#ffb25e';
/** No channel, trigger or math color, so a cursor never passes for one of them. */
const CURSOR_COLOR = '#f2f5f8';
/** Brightness of the channels behind a spectrum. */
const BEHIND = 0.45;
/** Brightness of the old traces that Persistence keeps. */
const KEPT = 0.5;
const DOUBT_COLOR = '#ff9d6b';
/** Short names for the side column. */
const SHORT: Partial<Record<MeasureType, string>> = {
  'Peak to peak': 'Pk‑Pk', Maximum: 'Max', Minimum: 'Min', Amplitude: 'Ampl', 'DC RMS': 'RMS', Overshoot: 'Over', Frequency: 'Freq', 'Duty cycle': 'Duty', 'Rise time': 'Rise', 'Fall time': 'Fall',
};

const LABEL = '11.500px system-ui';
export const SCREEN = { w: 549, h: 337 };
/** The screen grows by the height of the softkey labels while no menu is open. The grid leaves room for a message below it. */
const GROWTH = { screen: 38, grid: 34 };
/** The side column with the readouts takes the difference between the two widths. */
const GRID = { x: 20, y: 30, h: 293, wide: 515, narrow: 405 };
const STATE_COLORS: Record<State, string> = { Stop: '#ff8b80', Wait: '#ffd83d', Auto: '#ffd83d', Triggered: '#6fe58a' };

/** The place of a grid on the screen. Every grid starts at the same place on the left. */
export interface Area { y: number; w: number; h: number }
/** The grid for the whole sweep, and one below it for the part that Zoom spreads out. */
export function areasOf({ zoom, cursors, math, measures }: Settings, growth = 0): { whole: Area; part: Area | null } {
  const { y, wide, narrow } = GRID;
  const h = GRID.h + growth;
  const w = cursors.on || math.op !== 'Off' || measures.length ? narrow : wide;
  // The scale of the zoomed part goes between the two.
  return zoom.on ? { whole: { y, w, h: 104 }, part: { y: y + 121, w, h: h - 121 } } : { whole: { y, w, h }, part: null };
}

const toY = (divisions: number, { y, h }: Area) => y + h / 2 - divisions * (h / 8);

export interface Picture {
  settings: Settings;
  frame: Frame;
  traces: Trace[];
  /** The same sweeps on the time scale of Zoom. */
  zoom: Trace[] | null;
  /** The old traces that Persistence keeps, drawn for a screen with a menu. */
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
export function addTraces(canvas: HTMLCanvasElement, density: number, { whole, part }: ReturnType<typeof areasOf>, traces: Trace[], zoom: Trace[] | null): void {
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
  const add = (area: Area) => (trace: Trace) => {
    g.strokeStyle = colorOf(trace);
    // Halos would pile up into a thick band.
    outline(g, trace, area);
    g.stroke();
  };
  traces.forEach(add(whole));
  if (part) zoom?.forEach(add(part));
}

export function draw(canvas: HTMLCanvasElement, density: number, picture: Picture): void {
  const { settings, frame, traces, zoom, menu } = picture;
  const growth = menu === 'none' ? GROWTH : { screen: 0, grid: 0 };
  const tall = SCREEN.h + growth.screen;
  const [width, height] = [Math.round(SCREEN.w * density), Math.round(tall * density)];
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  canvas.style.height = `${tall}px`;
  const g = canvas.getContext('2d')!;
  g.setTransform(density, 0, 0, density, 0, 0);
  g.globalAlpha = 1;
  g.fillStyle = '#000';
  g.fillRect(0, 0, SCREEN.w, tall);
  const { whole, part } = areasOf(settings, growth.grid);
  drawWindow(g, picture, settings, traces, whole);
  if (part) {
    drawWindow(g, picture, detail(settings), zoom ?? [], part);
    drawZoom(g, settings, whole, part);
  }
  g.textAlign = 'left'; g.textBaseline = 'middle';

  drawTopBand(g, settings, frame, menu);
  drawHeading(g, settings, menu);
  drawReadouts(g, settings, frame);
}

/** The part of the sweep that Zoom spreads out, and the scale of that part. */
function drawZoom(g: CanvasRenderingContext2D, settings: Settings, { y, w, h }: Area, part: Area): void {
  const { tdiv, delay } = detail(settings);
  const place = (time: number) => GRID.x + (0.5 + (time - settings.delay) / (10 * settings.tdiv)) * w;
  const [left, right] = [place(delay - 5 * tdiv), place(delay + 5 * tdiv)];
  // A spectrum fills the whole width, so leave it bright.
  if (settings.math.op !== 'FFT') {
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(GRID.x, y, left - GRID.x, h);
    g.fillRect(right, y, GRID.x + w - right, h);
  }
  g.strokeStyle = CURSOR_COLOR; g.lineWidth = 1.2;
  g.strokeRect(left, y, right - left, h);
  g.font = LABEL; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  const middle = part.y - 8;
  g.textAlign = 'left';
  g.fillText(`Zoom ${si(tdiv, 's')}/`, GRID.x, middle);
  g.textAlign = 'right';
  g.fillText(`Delay ${si(delay, 's')}`, GRID.x + w, middle);
}

/** One grid with its traces, cursors and markers. The settings carry the time scale of the grid. */
function drawWindow(g: CanvasRenderingContext2D, picture: Picture, settings: Settings, traces: Trace[], area: Area): void {
  const { frame, history, selected, levelShown } = picture;
  const { channels, trigger, tdiv, delay, math, display } = settings;
  const whole = settings === picture.settings;
  drawGrid(g, display.grid / 50, area);

  g.save();
  g.beginPath();
  g.rect(GRID.x, area.y, area.w, area.h);
  g.clip();
  if (history) {
    g.globalAlpha = (display.trace / 100) * KEPT;
    // The grid may have grown since, so stretch the old traces to fit.
    const { whole: before, part } = areasOf(picture.settings);
    const { y, h } = (whole ? before : part) ?? before;
    const [across, down] = [history.width / SCREEN.w, history.height / SCREEN.h];
    g.drawImage(history, GRID.x * across, y * down, area.w * across, h * down, GRID.x, area.y, area.w, area.h);
  }
  g.lineJoin = 'round';
  const layer = ({ channel }: Trace) => (channel === 4 ? 2 : Number(channel === selected));
  for (const trace of [...traces].sort((a, b) => layer(a) - layer(b))) {
    g.strokeStyle = colorOf(trace);
    drawTrace(g, trace, area, (display.trace / 100) * (frame.sweeps > 1 && trace.channel < 4 ? 0.62 : 1) * (math.op === 'FFT' && trace.channel < 4 && whole ? BEHIND : 1));
  }
  g.globalAlpha = 1;
  // A spectrum and its cursors show only with the whole sweep.
  if (math.op === 'FFT' && !frame.mathless && whole) labelSpectrum(g, settings, frame.rate, area);
  if (whole || !inHertz(settings)) drawCursors(g, settings, frame.rate, area);
  const source = channels[trigger.source];
  const triggerY = source ? toY(trigger.level / source.scale + source.pos, area) : 0;
  if (levelShown && source) {
    g.strokeStyle = TRIGGER_COLOR;
    g.lineWidth = 1.2;
    g.setLineDash([5, 4]);
    g.beginPath(); g.moveTo(GRID.x, triggerY); g.lineTo(GRID.x + area.w, triggerY); g.stroke();
    g.setLineDash([]);
  }
  g.restore();

  // Markers for 0 V of each channel, the trigger time and the trigger level
  g.font = '700 10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const marks = channels.map(({ on, pos }, i) => ({ on, pos, name: String(i + 1), color: COLORS[i]! as string }));
  marks.push({ on: math.op !== 'Off' && math.op !== 'FFT' && !frame.mathless, pos: math.pos, name: 'M', color: MATH_COLOR });
  marks.forEach(({ on, pos, name, color }) => {
    if (!on) return;
    const y = clamp(toY(pos, area), area.y, area.y + area.h);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(2, y - 6); g.lineTo(12, y - 6); g.lineTo(18, y); g.lineTo(12, y + 6); g.lineTo(2, y + 6); g.fill();
    g.fillStyle = '#000';
    g.fillText(name, 8, y + 0.5);
    // A ground symbol tells that the marker shows 0 V. At the edge of the grid, 0 V may lie beyond it.
    if (name === 'M' || y <= area.y || y > area.y + area.h - 15) return;
    g.strokeStyle = color; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(8, y + 6); g.lineTo(8, y + 9.5);
    for (const [half, down] of [[5, 9.5], [3.2, 12], [1.4, 14.5]] as const) { g.moveTo(8 - half, y + down); g.lineTo(8 + half, y + down); }
    g.stroke();
  });
  g.fillStyle = TRIGGER_COLOR;
  const mark = clamp(GRID.x + (0.5 - delay / (10 * tdiv)) * area.w, GRID.x, GRID.x + area.w);
  g.beginPath(); g.moveTo(mark - 5, area.y - 1); g.lineTo(mark + 5, area.y - 1); g.lineTo(mark, area.y + 7); g.fill();
  if (source?.on) {
    const y = clamp(triggerY, area.y, area.y + area.h);
    const edge = GRID.x + area.w;
    g.beginPath(); g.moveTo(edge + 9.5, y - 6); g.lineTo(edge + 4, y - 6); g.lineTo(edge, y); g.lineTo(edge + 4, y + 6); g.lineTo(edge + 9.5, y + 6); g.fill();
    g.fillStyle = '#000'; g.font = '700 9px system-ui';
    g.fillText('T', edge + 5.5, y + 0.5);
  }
}

function drawGrid(g: CanvasRenderingContext2D, brightness: number, area: Area): void {
  const middle = GRID.x + area.w / 2;
  const lines = (alpha: number, path: () => void) => { g.strokeStyle = `rgba(165,180,200,${alpha * brightness})`; g.beginPath(); path(); g.stroke(); };
  g.lineWidth = 1;
  lines(0.42, () => {
    for (let i = 0; i <= 10; i++) { const x = GRID.x + (i * area.w) / 10; g.moveTo(x, area.y); g.lineTo(x, area.y + area.h); }
    for (let i = 0; i <= 8; i++) { const y = area.y + (i * area.h) / 8; g.moveTo(GRID.x, y); g.lineTo(GRID.x + area.w, y); }
  });
  lines(0.7, () => {
    const zero = toY(0, area);
    g.rect(GRID.x, area.y, area.w, area.h);
    g.moveTo(GRID.x, zero); g.lineTo(GRID.x + area.w, zero); g.moveTo(middle, area.y); g.lineTo(middle, area.y + area.h);
    for (let i = 0; i <= 50; i++) { const x = GRID.x + (i * area.w) / 50; g.moveTo(x, zero - 2.5); g.lineTo(x, zero + 2.5); }
    for (let i = 0; i <= 40; i++) { const y = area.y + (i * area.h) / 40; g.moveTo(middle - 2.5, y); g.lineTo(middle + 2.5, y); }
  });
}

function outline(g: CanvasRenderingContext2D, { from, step, low, high }: Trace, area: Area): void {
  g.beginPath();
  for (let i = 0; i < low.length; i++) {
    const x = GRID.x + (from + i * step) * area.w;
    const y = toY(clamp(low[i]!, -4.1, 4.1), area);
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
    if (high) g.lineTo(x, toY(clamp(high[i]!, -4.1, 4.1), area));
  }
}

function drawTrace(g: CanvasRenderingContext2D, trace: Trace, area: Area, alpha: number): void {
  outline(g, trace, area);
  // A soft halo, like phosphor behind glass. The small grid above a zoomed part goes without, which saves time.
  if (area.h > GRID.h / 2) {
    g.globalAlpha = alpha * 0.16; g.lineWidth = 4;
    g.stroke();
  }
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
function labelSpectrum(g: CanvasRenderingContext2D, { math }: Settings, rate: number, area: Area): void {
  const { low, high } = spanOf(math, rate);
  g.fillStyle = MATH_COLOR; g.font = LABEL; g.textBaseline = 'middle';
  g.textAlign = 'left';
  plate(g, reading(math.top, 'dBV'), GRID.x + 4, area.y + 9);
  plate(g, si(low, 'Hz'), GRID.x + 4, area.y + area.h - 8);
  g.textAlign = 'right';
  plate(g, si(high, 'Hz'), GRID.x + area.w - 4, area.y + area.h - 8);
}

function drawCursors(g: CanvasRenderingContext2D, settings: Settings, rate: number, area: Area): void {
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
    const at = GRID.x + (axes.x.place(value) / 10 + 0.5) * area.w;
    line(i, at, area.y, at, area.y + area.h);
    plate(g, `X${i + 1}`, at + 3, area.y + 22);
  });
  y.forEach((value, i) => {
    const at = toY(axes.y.place(value), area);
    line(i, GRID.x, at, GRID.x + area.w, at);
    plate(g, `Y${i + 1}`, GRID.x + area.w - 18, at - 4);
  });
  g.setLineDash([]);
}

/** The name of the open menu, above its softkeys. */
function drawHeading(g: CanvasRenderingContext2D, { channels, math }: Settings, menu: Menu): void {
  if (menu === 'none') return;
  g.fillStyle = typeof menu === 'number' ? COLORS[menu]! : menu === 'math' ? MATH_COLOR : '#cfd6df';
  const off = typeof menu === 'number' ? !channels[menu]!.on : menu === 'math' && math.op === 'Off';
  g.font = '600 11px system-ui';
  const heading = `${menuName(menu)}${off ? ', off' : ''}`;
  g.fillText(heading, 2, 330.5);
  const { width } = g.measureText(heading);
  g.globalAlpha = 0.45;
  g.fillRect(width + 8, 330, SCREEN.w - 10 - width, 1);
  g.globalAlpha = 1;
}

/** The source and level of the trigger. */
function triggerOf(settings: Settings): { text: string; color: string } {
  const { type, polarity, slope, source, coupling } = settings.trigger;
  const mark = type === 'Pulse width' ? { Positive: '⊓', Negative: '⊔' }[polarity] : { Rising: '↑', Falling: '↓', Either: '↕' }[slope];
  // Line has neither coupling nor a level.
  const rest = source === 5 ? '' : `${{ DC: '', 'LF reject': ' LFR', 'HF reject': ' HFR' }[coupling]} ${si(shownLevel(settings), 'V')}`;
  return { text: `${mark} ${SOURCES[source]}${rest}`, color: COLORS[source] ?? COLORS[4] };
}

function drawTopBand(g: CanvasRenderingContext2D, settings: Settings, { state, rate }: Frame, menu: Menu): void {
  const small = LABEL;
  const bold = '600 12.500px system-ui';
  g.textAlign = 'left';
  settings.channels.forEach(({ on, coupling, ratio, limit, invert }, i) => {
    const x = 1 + i * 85;
    if (i === menu) {
      g.beginPath(); g.roundRect(x, 1, 83, 27, 4);
      g.globalAlpha = 0.2; g.fillStyle = COLORS[i]!; g.fill();
      g.globalAlpha = 1; g.strokeStyle = COLORS[i]!; g.lineWidth = 1; g.stroke();
    }
    g.fillStyle = on ? COLORS[i]! : '#262b32';
    g.beginPath(); g.roundRect(x + 2, 2.5, 13, 13, 3); g.fill();
    g.font = bold;
    g.fillStyle = on ? '#000' : '#8a94a1';
    g.fillText(String(i + 1), x + 5, 9.5);
    g.fillStyle = on ? COLORS[i]! : '#8a94a1';
    if (on) g.fillText(`${si(shownVolts(settings, i), 'V')}/`, x + 18, 9.5, 63);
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
  g.fillText(`${si(settings.tdiv, 's')}/`, 347, 9.5, 62);
  g.fillText(si(settings.delay, 's'), 414, 9.5, 66);
  g.fillStyle = '#a3adb9'; g.font = small;
  g.fillText(si(rate, 'Sa/s'), 347, 22, 62);
  g.fillText('Delay', 414, 22);
  g.textAlign = 'right';
  const { text, color } = triggerOf(settings);
  g.fillStyle = color;
  g.fillText(text, SCREEN.w - 3, 22, 98);
  g.fillStyle = STATE_COLORS[state]; g.font = bold;
  g.fillText(state, SCREEN.w - 3, 9.5);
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

/** The side column shows only while cursors, math or measurements have something to read. */
function drawReadouts(g: CanvasRenderingContext2D, settings: Settings, { rate, readings, mathless }: Frame): void {
  const { cursors, math, measures } = settings;
  const rows: Row[] = [];
  const title = (name: string) => { rows.push({ kind: 'title', name, value: '', color: '#b3bdc9', valueColor: '#fff' }); };
  const line = (name: string, value = '', color: string = '#fff', valueColor = color) => { rows.push({ kind: 'line', name, value, color, valueColor }); };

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

  const right = SCREEN.w - 3;
  const left = right - 107;
  let y = GRID.y;
  rows.forEach(({ kind, name, value, color, valueColor }, i) => {
    const heading = kind === 'title';
    if (heading) {
      if (i) y -= HEIGHT.gap;
      g.fillStyle = '#20262e'; g.fillRect(left - 4, y, right - left + 7, 14);
    }
    const middle = heading ? y + 7.5 : y;
    g.font = heading ? '600 11px system-ui' : '12px system-ui';
    g.fillStyle = color;
    g.fillText(name, left, middle, value ? right - left - 40 : right - left);
    if (value) { g.fillStyle = valueColor; g.textAlign = 'right'; g.fillText(value, right, middle, 66); g.textAlign = 'left'; }
    y += HEIGHT[kind];
  });
}

/** The screen in words, for screen readers. */
export function describe(settings: Settings, { state, rate, readings }: Frame): string {
  const { channels, trigger, tdiv, zoom, cursors, measures, display } = settings;
  const parts = [{ Stop: 'Stopped', Wait: 'Waiting for a trigger', Auto: 'Not triggered', Triggered: 'Triggered' }[state], `${si(tdiv, 's')} per division`];
  channels.forEach(({ on, coupling, ratio, limit, invert }, i) => {
    if (on) parts.push(`Channel ${i + 1} at ${si(shownVolts(settings, i), 'V')} per division, ${coupling} coupling, ${ratio}x probe${limit ? ', 20 MHz limit' : ''}${invert ? ', inverted' : ''}`);
  });
  parts.push(`${trigger.mode} trigger mode`, `Trigger on ${trigger.type === 'Edge' ? '' : `${trigger.polarity.toLowerCase()} pulses ${trigger.when === 'Shorter' ? 'shorter' : 'longer'} than ${si(trigger.width, 's')} on `}${SOURCES[trigger.source]}${trigger.source === 5 ? '' : ` at ${si(shownLevel(settings), 'V')}`}${trigger.source === 5 || trigger.coupling === 'DC' ? '' : ` with ${trigger.coupling}`}`, si(rate, 'Sa/s'));
  if (zoom.on) parts.push(`Zoom at ${si(detail(settings).tdiv, 's')} per division`);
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
