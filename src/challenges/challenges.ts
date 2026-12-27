import { startBench } from '../bench/bench';
import type { Bench } from '../bench/bench';
import type { BoardName } from '../bench/boards';
import { BOUNCES } from '../bench/circuits';
import { inputsFor } from '../bench/inputs';
import { drawTones } from '../bench/mystery';
import type { Unknowns } from '../bench/unknowns';
import { si } from '../number';
import { pick, spread } from '../random';
import type { Random } from '../random';
import { SHORTEST_HOLDOFF } from '../scope/settings';
import type { Settings } from '../scope/settings';
import { extremes } from '../scope/trigger';
import { instant } from '../signals/time';
import { FLAT } from './judge';
import type { Field, Verdict } from './judge';

/** A challenge with its values drawn. */
export interface Task {
  text: string;
  fields: Field[];
  unknowns: Unknowns;
  /** One good way to do it. */
  setup: string;
  /** Set up more than the board before the start. */
  prepare?: (bench: Bench, settings: Settings) => void;
  /** Judge the bench itself, for a task without fields. */
  inspect?: (bench: Bench) => Verdict;
}
export interface Challenge {
  title: string;
  board: BoardName;
  draw: (random: Random) => Task;
}

type Rest = Pick<Field, 'example' | 'advice'> & Partial<Field>;
/** A field with a number. Allow 5 percent unless the display cannot resolve that much. */
const field = (label: string, unit: Field['unit'], truth: number, rest: Rest): Field => ({ label, unit, truth, room: 0.05 * Math.abs(truth), ...rest });

const SHAPES = { sine: 'Sine', square: 'Square', triangle: 'Triangle' } as const;

/** Characters with a start and a stop bit. At least one bit stands alone, so its width shows. */
function burst(random: Random): string {
  for (;;) {
    const text = Array.from({ length: 3 }, () => `0${Array.from({ length: 8 }, () => (random() < 0.5 ? '0' : '1')).join('')}1`).join('');
    if (/010/.test(text) && /101/.test(text)) return text;
  }
}

/** Ripple as a good probe shows it with the bandwidth limit on. A 1x probe is slower and leaves out part of the spikes. */
function rippleOf(unknowns: Unknowns, ten: boolean): number {
  const bench: Bench = { ...startBench(), board: 'Power', unknowns };
  bench.probes = bench.probes.map((probe, i) => ({ ...probe, ten, trim: 0, tip: i ? null : 'p-rail', clip: i ? null : 'p-g3' }));
  const [low, high] = extremes(inputsFor(bench, [{ coupling: 'AC', limit: true, invert: false }])[0]!, instant(0));
  return (high - low) * (ten ? 10 : 1);
}

/** The scope starts at a rate where the fast sine passes for a slow one. */
const SLOW = { tdiv: 1e-3, rate: 1e7 };

export const CHALLENGES: readonly Challenge[] = [
  {
    title: 'Compensate a probe',
    board: 'Probe',
    draw: (random) => {
      const trims = Array.from({ length: 5 }, () => pick(random, [-1, 1]) * (0.12 + Math.round(random() * 16) / 100));
      return {
        text: 'Connect probe 1 to the 1 kHz square wave of the scope and leave its switch at 10x. Turn the brass screw beside the switch until the trace has flat tops.',
        fields: [],
        unknowns: { screw: true },
        setup: 'Tip 1 on the square wave, clip 1 on the ground beside it, 500 mV/div, 200 µs/div. Turn the screw until the corners are square.',
        prepare: (bench) => { trims.forEach((trim, i) => { bench.probes[i]!.trim = trim; }); },
        inspect: (bench) => {
          const { tip, clip, ten, trim } = bench.probes[0]!;
          if (tip !== 'comp') return { good: false, text: 'Connect the tip of probe 1 to the square wave terminal first.' };
          if (!clip) return { good: false, text: 'Connect the ground clip of probe 1 too.' };
          if (!ten) return { good: false, text: 'Set probe 1 to 10x. The screw has no effect at 1x.' };
          if (Math.abs(trim) <= FLAT) return { good: true, text: 'Correct.' };
          return { good: false, text: `The corners ${trim > 0 ? 'still overshoot' : 'are still round'}. Watch them and turn the screw.` };
        },
      };
    },
  },
  {
    title: 'Identify a waveform',
    board: 'Mystery',
    draw: (random) => {
      const shape = pick(random, ['sine', 'square', 'triangle'] as const);
      const [freq, ampl] = [spread(random, 300, 3e5), spread(random, 0.4, 4)];
      const offset = Math.round((random() * 2 - 1) * 100) / 100;
      return {
        text: 'Connect to point A. Describe the signal.',
        unknowns: { wave: { shape, freq, ampl, offset, duty: 0.5 } },
        fields: [
          { label: 'Shape', unit: '', truth: SHAPES[shape], room: 0, example: 'Sine', options: Object.values(SHAPES), advice: 'Check the shape. Show two or three cycles.' },
          field('Frequency', 'Hz', freq, { example: '1.5k', advice: 'Check the frequency. Show at least one full cycle.' }),
          // Noise adds a little to every peak to peak reading.
          field('Peak to peak', 'V', ampl, { example: '500m', room: 0.08 * ampl, peaksAt: 'm-a', advice: 'Check the peak to peak voltage. Fill most of the screen, with AC coupling if needed.' }),
          field('Offset', 'V', offset, { example: '200m', room: 0.05 * Math.abs(offset) + 0.04 * ampl, steady: true, advice: 'Check the offset. Use DC coupling and read the mean.' }),
        ],
        setup: 'Compensated 10x probe, tip on A, clip on a GND. Press Auto Scale. Measure frequency, peak to peak and mean. Use AC coupling to fill the screen with a small wave.',
      };
    },
  },
  {
    title: 'Measure ripple',
    board: 'Power',
    draw: (random) => {
      const unknowns = { resistance: spread(random, 0.008, 0.04) };
      const [least, most] = [rippleOf(unknowns, false), rippleOf(unknowns, true)];
      const ripple = (least + most) / 2;
      return {
        text: 'Measure the peak to peak ripple on the 5 V rail. Turn on the 20 MHz limit.',
        unknowns,
        fields: [field('Ripple', 'V', ripple, { example: '50m', room: (most - least) / 2 + 0.12 * least, peaksAt: 'p-rail', advice: 'Check the ripple. Noise adds to it, so use a small scale and averaging, or a 1x probe.' })],
        setup: '1x probe, AC coupling, 20 MHz limit on, 5 µs/div. Add averaging and measure peak to peak.',
      };
    },
  },
  {
    title: 'Measure rise time',
    board: 'Digital',
    draw: (random) => {
      const rise = spread(random, 3e-8, 3e-7);
      return {
        text: 'Measure the rise time of PWM.',
        unknowns: { rise },
        fields: [field('Rise time', 's', rise, { example: '50n', room: 0.07 * rise, fastAt: 'd-pwm', advice: 'Check the rise time. Spread one rising edge over a few divisions. Time it from 10 to 90 percent.' })],
        setup: 'Tip on PWM, 10x probe, 1 V/div, rising edge at 1.65 V. Turn the time knob until the edge covers two divisions or more. Measure rise time.',
      };
    },
  },
  {
    title: 'Find a cutoff',
    board: 'Filter',
    draw: (random) => {
      const capacitor = spread(random, 3.3e-9, 4.7e-8);
      const cutoff = 1 / (2 * Math.PI * 1600 * capacitor);
      const freq = Number((cutoff * 10 ** (random() * 0.8 - 0.35)).toPrecision(2));
      return {
        text: 'Compare RC out with Input on the Filter board. Find the frequency where RC out falls to 71 percent of Input. Compensate both probes first. Push the Frequency knob for fine steps.',
        unknowns: { capacitor },
        fields: [
          field('Cutoff', 'Hz', cutoff, { example: '1.5k', room: 0.08 * cutoff, trimmed: ['f-in', 'f-rc'], advice: 'Check the cutoff. Compare the two readings at each frequency, because Input also changes a little.' }),
          field(`Phase at ${si(freq, 'Hz', 2)}`, '°', (Math.atan(freq / cutoff) * 180) / Math.PI, { example: '30', room: 3, trimmed: ['f-in', 'f-rc'], advice: 'Check the phase. Show two cycles of both channels.' }),
        ],
        setup: 'CH1 on Input and CH2 on RC out, clips on a GND, both at 10x and compensated. Set the generator to a sine. Measure AC RMS on both and phase from CH1 to CH2.',
      };
    },
  },
  {
    title: 'Stabilize a burst',
    board: 'Digital',
    draw: (random) => {
      const [pattern, bitTime] = [burst(random), spread(random, 3e-6, 2.5e-5)];
      /** From the first edge to the last. A shorter holdoff lets the scope trigger inside the burst. */
      const length = (Math.max(pattern.lastIndexOf('01'), pattern.lastIndexOf('10')) + 1) * bitTime;
      return {
        text: 'Data sends one burst every millisecond. Use holdoff to make it stand still. Then measure the time of one bit.',
        unknowns: { burst: { pattern, bitTime } },
        fields: [field('Bit time', 's', bitTime, { example: '10u', stands: (holdoff) => holdoff % 1e-3 > length, advice: 'Check the bit time. Measure the narrowest pulse in the burst.' })],
        setup: '1 V/div, 50 µs/div, falling edge at 1.65 V. Set a holdoff longer than the burst and the screen, but shorter than 1 ms. Put cursors on the narrowest pulse.',
      };
    },
  },
  {
    title: 'Catch a button press',
    board: 'Digital',
    draw: (random) => {
      const bounce = Number((0.4 * 6 ** random()).toFixed(2));
      return {
        text: 'Catch one press of the red button. Measure how long the contacts bounce, from the first edge to the last.',
        unknowns: { bounce },
        fields: [field('Bounce time', 's', BOUNCES.at(-1)! * bounce, { example: '2m', advice: 'Check the bounce time. Start at the first falling edge and include every bounce.' })],
        setup: 'Tip on Button, clip on a GND, 1 V/div with 0 V near the bottom, falling edge at 1.5 V, 500 µs/div. Press Single, then the red button. Move the trigger point left and use cursors.',
      };
    },
  },
  {
    title: 'Find a rare glitch',
    board: 'Digital',
    draw: (random) => {
      const glitch = spread(random, 3e-8, 1.2e-7);
      return {
        text: 'Ready carries a short extra pulse once in 199 cycles. Measure its width.',
        unknowns: { glitch },
        fields: [field('Width', 's', glitch, { example: '50n', room: Math.max(0.05 * glitch, 2.5e-9), fastAt: 'd-flag', advice: 'Check the width. Trigger on pulses shorter than 200 ns and measure at half height.' })],
        setup: '1 V/div. Pulse width trigger, positive, shorter than 200 ns, at 1.65 V. Use Normal mode and 50 ns/div. Measure + Width.',
      };
    },
  },
  {
    title: 'Find a hidden tone',
    board: 'Mystery',
    draw: (random) => {
      const tones = drawTones(random);
      return {
        text: 'Point B carries a large tone and a small one. Find the small one.',
        unknowns: { tones },
        fields: [
          field('Frequency', 'Hz', tones.small, { example: '1.5k', room: 0.02 * tones.small, advice: 'Check the frequency. Use a slow time scale for a sharp spectrum, and put a cursor on the smaller peak.' }),
          field('Below large', 'dB', tones.below, { example: '20', room: 1.5, advice: 'Check the level. Put one voltage cursor on each peak and read the difference.' }),
        ],
        setup: 'FFT of the channel, 1 ms/div, 50 kHz span, flat top window. Turn the channel off for a clear view. Put the cursors on the math trace.',
      };
    },
  },
  {
    title: 'Spot an alias',
    board: 'Mystery',
    draw: (random) => {
      const alias = 200 + Math.round(random() * 600);
      const fast = (1 + Math.floor(random() * 5)) * SLOW.rate + pick(random, [-1, 1]) * alias;
      return {
        text: 'Point C seems to carry a slow sine. Press Stop to see it better. Find its true frequency.',
        unknowns: { fast },
        fields: [field('Frequency', 'Hz', fast, { example: '1.5k', advice: 'Check the frequency. Let the scope run, turn to faster time scales and watch the sample rate.' })],
        setup: '50 ns/div, where the scope takes 1 GSa/s. The frequency then stays the same on every faster scale.',
        prepare: (bench, settings) => {
          bench.probes.forEach((probe, i) => Object.assign(probe, { tip: i ? null : 'm-c', clip: i ? null : 'm-g3' }));
          Object.assign(settings, { tdiv: SLOW.tdiv, delay: 0, memory: 1e5 });
          settings.channels.forEach((channel, i) => { channel.on = i === 0; });
          Object.assign(settings.channels[0]!, { ratio: bench.probes[0]!.ten ? 10 : 1, scale: bench.probes[0]!.ten ? 0.05 : 0.5, pos: 0, coupling: 'DC', limit: false });
          Object.assign(settings.trigger, { type: 'Edge', source: 0, slope: 'Rising', level: 0, mode: 'Auto', coupling: 'DC', holdoff: SHORTEST_HOLDOFF });
          Object.assign(settings.cursors, { on: false, source: 0 });
          Object.assign(settings.acquire, { mode: 'Sample' });
          settings.math.op = 'Off';
          settings.zoom.on = false;
        },
      };
    },
  },
];
