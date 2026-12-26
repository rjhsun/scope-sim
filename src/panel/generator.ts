import type { Generator } from '../bench/generator';
import { clamp, si, step125 } from '../number';
import { $, el, refresh, watch } from './dom';
import { knob } from './knob';

const SHAPES: Record<Generator['shape'], string> = {
  sine: 'M2 8c4-9 8-9 11 0s7 9 11 0', square: 'M2 12V3h10v9h11V3', triangle: 'M2 8l5-6 10 11 6-6', pulse: 'M2 12h5V3h4v9h12',
};

/** Fill the function generator card. The result sets its knobs back to coarse steps. */
export function buildGenerator(generator: Generator, changed: () => void): () => void {
  for (const [shape, d] of Object.entries(SHAPES) as [Generator['shape'], string][]) {
    const button = el('button', { type: 'button', ariaLabel: shape, title: shape });
    button.innerHTML = `<svg viewBox="0 0 26 15"><path d="${d}"/></svg>`;
    button.addEventListener('click', () => { generator.shape = shape; changed(); refresh(); });
    watch(() => { button.ariaPressed = String(generator.shape === shape); });
    $('gen-waves').append(button);
  }

  const fine = { freq: false, ampl: false };
  const scaled = (name: 'freq' | 'ampl', low: number, high: number) => (n: number) => {
    const near = fine[name] ? Number((generator[name] * 1.01 ** n).toPrecision(3)) : step125(generator[name], Math.sign(n));
    generator[name] = clamp(near, low, high);
    changed();
  };
  const stepped = (name: 'offset' | 'duty', size: number, low: number, high: number) => (n: number) => {
    generator[name] = clamp(Math.round((generator[name] + n * size) * 100) / 100, low, high);
    changed();
  };
  const row = (label: string, text: () => string, dial: HTMLElement, visible = () => true, isFine = () => false) => {
    const value = el('output');
    const note = el('small', {}, 'Fine steps');
    const made = el('div', { className: 'setting' }, dial, el('span', {}, label, note), value);
    watch(() => { value.textContent = text(); made.hidden = !visible(); note.hidden = !isFine(); });
    $('gen-settings').append(made);
  };
  const [freq, ampl] = [() => si(generator.freq, 'Hz'), () => `${si(generator.ampl, 'V')}pp`];
  const [offset, duty] = [() => si(generator.offset, 'V'), () => `${Math.round(generator.duty * 100)} %`];
  row('Frequency', freq, knob({ name: 'Generator frequency', size: 28, turn: scaled('freq', 1, 25e6), push: () => { fine.freq = !fine.freq; }, fine: () => fine.freq, text: freq }), undefined, () => fine.freq);
  row('Amplitude', ampl, knob({ name: 'Generator amplitude', size: 28, turn: scaled('ampl', 0.02, 10), push: () => { fine.ampl = !fine.ampl; }, fine: () => fine.ampl, text: ampl }), undefined, () => fine.ampl);
  row('Offset', offset, knob({ name: 'Generator offset', size: 28, travel: 6, quick: true, turn: stepped('offset', 0.05, -5, 5), push: () => { generator.offset = 0; changed(); }, text: offset }));
  // Only a pulse has a duty cycle to set.
  row('Duty', duty, knob({ name: 'Generator pulse duty cycle', size: 28, travel: 6, quick: true, turn: stepped('duty', 0.01, 0.05, 0.95), push: () => { generator.duty = 0.2; changed(); }, text: duty }), () => generator.shape === 'pulse');
  return () => { Object.assign(fine, { freq: false, ampl: false }); };
}
