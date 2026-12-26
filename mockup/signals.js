// Canned signals for the mockup. The real simulation replaces this file.
'use strict';

const TAU = 2 * Math.PI;
const MAINS = 60;
const now = () => performance.now() / 1000;
const frac = (x) => x - Math.floor(x);
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

/** Step from 0 to 1 at time 0 with a 10 to 90 percent rise time. */
const edge = (t, rise) => (t < -3 * rise ? 0 : t > 3 * rise ? 1 : 0.5 + 0.5 * Math.tanh((2.197 * t) / rise));

/** Pulse train from 0 to 1. */
function pulses(t, period, duty, rise) {
  const at = frac(t / period) * period;
  return edge(at, rise) - edge(at - duty * period, rise) + edge(at - period, rise);
}
const triangle = (t, period) => 1 - 4 * Math.abs(frac(t / period + 0.25) - 0.5);

/** Steady state of a one pole low pass filter driven by a periodic signal, as a lookup. */
function lowpass(fn, period, tau) {
  const size = 1024;
  const keep = Math.exp(-period / size / tau);
  const run = (start, out) => {
    let y = start;
    for (let i = 0; i < size; i++) {
      if (out) out[i] = y;
      y = y * keep + fn(((i + 0.5) / size) * period) * (1 - keep);
    }
    return y;
  };
  const table = new Float64Array(size);
  run(run(0) / (1 - Math.exp(-period / tau)), table);
  return (t) => {
    const at = frac(t / period) * size;
    const i = Math.floor(at) % size;
    return table[i] + (table[(i + 1) % size] - table[i]) * (at - Math.floor(at));
  };
}

const gen = { shape: 'sine', freq: 1000, ampl: 2, offset: 0, duty: 0.2 };
function genNode() {
  const { shape, freq, ampl, offset, duty } = gen;
  const period = 1 / freq;
  const rise = Math.min(10e-9, period / 10);
  const unit = {
    sine: (t) => Math.sin(TAU * frac(t * freq)),
    square: (t) => 2 * pulses(t, period, 0.5, rise) - 1,
    triangle: (t) => triangle(t, period),
    pulse: (t) => 2 * pulses(t, period, duty, rise) - 1,
  }[shape];
  return { fn: (t) => offset + (ampl / 2) * unit(t), T: period };
}

/** The push button. It bounces before it settles low, and returns high later. */
let pressedAt = -Infinity;
const BOUNCES = [0, 1.1e-4, 1.8e-4, 4.2e-4, 5e-4, 9.3e-4, 9.8e-4];
function button(t) {
  const since = t - pressedAt;
  if (since < 0 || since > 0.25) return 3.3;
  return BOUNCES.filter((b) => since >= b).length % 2 ? 0 : 3.3;
}

const DATA_BITS = '0101001101' + '0110010101' + '0001101001';
function data(t) {
  const at = frac(t / 1e-3) * 1e-3;
  const bit = Math.floor(at / 8.68e-6);
  return bit < DATA_BITS.length && DATA_BITS[bit] === '0' ? 0 : 3.3;
}

function switching(t) {
  const T = 1e-5;
  const at = frac(t / T) * T;
  const fall = at - 0.42 * T;
  const ring = (s) => (s > 0 ? Math.exp(-s / 6e-8) * Math.sin(TAU * 3e7 * s) : 0);
  return 12 * pulses(t, T, 0.42, 8e-9) + 4 * ring(at) - 3 * ring(fall);
}

/** Every node that a tip can touch. T is the repeat time that the trigger search covers. */
const NODES = {
  gnd: () => ({ fn: () => 0, T: 1e-3 }),
  comp: () => ({ fn: (t) => 2.5 * pulses(t, 1e-3, 0.5, 5e-7), T: 1e-3 }),
  genOut: genNode,
  genSync: () => ({ fn: (t) => 3.3 * pulses(t, 1 / gen.freq, 0.5, Math.min(5e-9, 0.1 / gen.freq)), T: 1 / gen.freq }),
  rc: () => { const g = genNode(); return { fn: lowpass(g.fn, g.T, 1.6e-5), T: g.T }; },
  buffer: () => { const g = genNode(); const low = lowpass(g.fn, g.T, 1.6e-5); return { fn: (t) => 2 * low(t), T: g.T }; },
  divider: () => { const g = genNode(); const low = lowpass(g.fn, g.T, 1.6e-5); return { fn: (t) => low(t) * 0.95, T: g.T }; },
  clock: () => ({ fn: (t) => 3.3 * pulses(t, 1e-7, 0.5, 4e-9), T: 1e-7 }),
  pwm: () => ({ fn: (t) => 3.3 * pulses(t, 5e-5, 0.35, 1e-8), T: 5e-5 }),
  data: () => ({ fn: data, T: 1e-3 }),
  flag: () => ({
    fn: (t) => {
      const cycle = Math.floor(t / 1e-6);
      const at = t - cycle * 1e-6;
      const glitch = cycle % 97 === 0 ? edge(at - 7e-7, 4e-9) - edge(at - 7.4e-7, 4e-9) : 0;
      return 3.3 * clamp(pulses(t, 1e-6, 0.5, 5e-9) + glitch, 0, 1.05);
    },
    T: 1e-6,
  }),
  button: () => ({ fn: button, T: 1, once: true }),
  rect: () => ({ fn: (t) => { const p = frac(t * 2 * MAINS); return 9.2 - (p < 0.85 ? p / 0.85 : (1 - p) / 0.15); }, T: 1 / (2 * MAINS) }),
  sw: () => ({ fn: switching, T: 1e-5 }),
  rail: () => ({ fn: (t) => 5 + 0.02 * triangle(t, 1e-5) + 0.012 * (switching(t) - 12 * pulses(t, 1e-5, 0.42, 8e-9)), T: 1e-5 }),
  mysteryA: () => ({ fn: (t) => 0.6 + 0.7 * triangle(t, 1 / 3200), T: 1 / 3200 }),
  mysteryB: () => ({ fn: (t) => Math.sin(TAU * frac(t * 20000)) + 0.05 * Math.sin(TAU * frac(t * 26000)), T: 5e-4 }),
  mysteryC: () => ({ fn: (t) => 1.8 * pulses(t, 4e-6, 0.12, 2e-8) - 0.4, T: 4e-6 }),
  mysteryD: () => ({ fn: (t) => { const at = frac(t / 2e-3) * 2e-3; return at < 5e-4 ? 1.2 * Math.sin(TAU * at * 16000) : 0; }, T: 2e-3 }),
};

const cache = new Map();
/** Look up a node, its average and its extremes. Recompute after a generator change. */
function node(name) {
  const key = name + JSON.stringify(gen);
  let found = cache.get(key);
  if (!found) {
    if (cache.size > 200) cache.clear();
    found = NODES[name]();
    let sum = 0; let low = Infinity; let high = -Infinity;
    for (let i = 0; i < 2000; i++) {
      const v = found.fn((i / 2000) * found.T);
      sum += v; low = Math.min(low, v); high = Math.max(high, v);
    }
    Object.assign(found, { mean: sum / 2000, low, high });
    // What a wrongly trimmed 10x probe follows at low frequency only.
    found.slow = found.once ? found.fn : lowpass(found.fn, found.T, 1e-4);
    cache.set(key, found);
  }
  return found;
}

// Numbers with SI prefixes
const PREFIXES = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
function si(value, unit, digits = 3) {
  if (!Number.isFinite(value)) return '---';
  const rounded = Number(value.toPrecision(digits));
  if (Math.abs(rounded) < 1e-12) return `0 ${unit}`;
  const [size, letter] = PREFIXES.find(([s]) => Math.abs(rounded) >= s * 0.999999) ?? PREFIXES.at(-1);
  const scaled = Math.abs(rounded / size);
  const places = Math.max(0, digits - 1 - Math.floor(Math.log10(scaled) + 1e-9));
  return `${rounded < 0 ? '−' : ''}${scaled.toFixed(places)} ${letter}${unit}`;
}
function parseSi(text) {
  const match = /^\s*([-+−]?\d*\.?\d+(?:e[-+]?\d+)?)\s*([GMkmuµn]?)(?:Hz|V|s)?(?:pp)?\s*$/i.exec(text.replace(',', '.'));
  if (!match) return NaN;
  const scale = { G: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, u: 1e-6, 'µ': 1e-6, n: 1e-9 }[match[2]] ?? 1;
  return Number(match[1].replace('−', '-')) * scale;
}

/** Next value in the 1, 2, 5 sequence. */
function step125(value, direction) {
  const all = [1, 2, 5];
  const decade = Math.floor(Math.log10(value) + 1e-9);
  const list = [];
  for (let d = decade - 1; d <= decade + 1; d++) for (const m of all) list.push(Number(`${m}e${d}`));
  return direction > 0 ? list.find((v) => v > value * 1.0001) : list.findLast((v) => v < value * 0.9999);
}
