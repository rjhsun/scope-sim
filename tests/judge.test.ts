import { describe, expect, test } from 'vitest';
import { CHALLENGES } from '../src/challenges/challenges';
import { aliasOf, parseSi, show } from '../src/challenges/judge';
import { Station } from './station';
import { random } from './support';

test.each([
  ['1.5k', 1500], ['1.5 kHz', 1500], ['20m', 0.02], ['20 mV', 0.02], ['3 ms', 0.003], ['3 MHz', 3e6], ['50 ns', 5e-8], ['10us', 1e-5], ['10 µs', 1e-5],
  ['-.5', -0.5], ['−0.5 V', -0.5], ['1,5', 1.5], ['2e3', 2000], ['35°', 35], ['-26 dB', -26], ['2 Vpp', 2], ['4.', 4],
])('reads %s', (text, value) => expect(parseSi(text)).toBeCloseTo(value, 12));
test.each(['', 'k', '1.5.2', '3 apples', '1 2'])('refuses "%s"', (text) => expect(parseSi(text)).toBeNaN());

describe('hints', () => {
  /** Waveform at point A with a probe in some state. */
  const waveform = (probe: { trim?: number; ten?: boolean } = {}) => {
    let task = CHALLENGES[1]!.draw(random(1));
    const next = random(2);
    while (task.unknowns.wave!.shape !== 'sine' || task.unknowns.wave!.freq < 2e4 || Math.abs(task.unknowns.wave!.offset) < 0.4) task = CHALLENGES[1]!.draw(next);
    const station = new Station(task);
    station.connect('Mystery', { tip: 'm-a', clip: 'm-g1', ...probe });
    station.autoScale();
    const { freq, ampl, offset } = task.unknowns.wave!;
    return { station, freq, ampl, offset };
  };

  test('a voltage off by 10 points to the probe ratio', () => {
    const { station, freq, ampl, offset } = waveform();
    for (const factor of [10, 0.1]) expect(station.check('Sine', freq, ampl * factor, offset)).toMatchObject({ good: false, field: 2, text: expect.stringContaining('Probe softkey') });
  });
  test('the reading of an untrimmed probe points to compensation', () => {
    const { station, freq, offset } = waveform({ trim: 0.22 });
    expect(station.check('Sine', freq, station.read('Peak to peak'), offset)).toMatchObject({ good: false, field: 2, text: expect.stringContaining('compensation') });
  });
  test('names other known errors', () => {
    const { station, freq, ampl, offset } = waveform();
    expect(station.check('Square', freq, ampl, offset)).toMatchObject({ field: 0 });
    expect(station.check('Sine', 1 / freq, ampl, offset).text).toContain('period');
    expect(station.check('Sine', 1e6 / freq, ampl, offset).text).toMatch(/period.*prefix/);
    expect(station.check('Sine', freq / 1000, ampl, offset).text).toContain('Type k for kilo');
    expect(station.check('Sine', freq, ampl / 2, offset).text).toContain('half');
    expect(station.check('Sine', freq, ampl, 0).text).toContain('AC coupling');
    expect(station.check('Sine', freq, '', offset).text).toBe('Fill in peak to peak.');
    expect(station.check('Sine', 'fast', ampl, offset).text).toContain('1.5k');
    expect(station.check('Sine', freq, ampl, offset).good).toBe(true);
  });
  test('a rise time without its prefix gets the prefix hint', () => {
    const task = CHALLENGES[3]!.draw(random(5));
    const station = new Station(task);
    station.connect('Digital', { tip: 'd-pwm', clip: 'd-g2' });
    station.run(0.01, 1);
    expect(station.check((task.fields[0]!.truth as number) * 1e9).text).toContain('Type n for nano');
  });
  test('a cutoff read through an untrimmed probe points to compensation', () => {
    const station = new Station(CHALLENGES[4]!.draw(random(5)));
    const [cutoff, phase] = station.task.fields.map(({ truth }) => truth as number);
    for (const [trims, name] of [[[0, -0.18], 'Probe 2'], [[0.22, 0], 'Probe 1']] as const) {
      station.connect('Filter', { tip: 'f-in', clip: 'f-g1', trim: trims[0] }, { tip: 'f-rc', clip: 'f-g2', trim: trims[1] });
      station.run(0.01, 1);
      expect(station.check(cutoff! * 0.6, phase!).text).toContain(`${name} needs compensation`);
      expect(station.check(cutoff!, phase! + 9).text).toContain(`${name} needs compensation`);
    }
    station.connect('Filter', { tip: 'f-in', clip: 'f-g1', trim: 0.22, ten: false }, { tip: 'f-rc', clip: 'f-g2' });
    expect(station.check(cutoff! * 0.6, phase!).text).toContain('Compare');
  });
  test('the alias on the first screen points to the sample rate', () => {
    const next = random(4);
    for (let i = 0; i < 5; i++) {
      const task = CHALLENGES[9]!.draw(next);
      const station = new Station(task);
      station.connect('Mystery', {});
      task.prepare!(station.bench, station.settings);
      const seen = station.read('Frequency');
      expect(seen / aliasOf(task.unknowns.fast!, 1e7)).toBeCloseTo(1, 1);
      expect(station.check(seen)).toMatchObject({ good: false, text: expect.stringContaining('alias at 10.0 MSa/s') });
    }
  });
  test('compensation asks for the right direction', () => {
    const station = new Station(CHALLENGES[0]!.draw(random(1)));
    station.connect('Filter', { trim: 0, tip: 'f-in' });
    expect(station.check().text).toContain('square wave terminal');
    station.connect('Filter', { trim: 0.1, tip: 'comp' });
    expect(station.check().text).toContain('down');
    station.connect('Filter', { trim: -0.1, tip: 'comp' });
    expect(station.check().text).toContain('up');
    station.connect('Filter', { trim: 0, ten: false, tip: 'comp' });
    expect(station.check().text).toContain('10x');
  });
});

test('each task reveals its values, and its true values pass', () => {
  const next = random(9);
  for (const { draw } of CHALLENGES) {
    const task = draw(next);
    const station = new Station(task);
    station.connect('Filter');
    station.run(0.01, 1);
    if (task.fields.length) expect(station.check(...task.fields.map(({ truth }) => truth)).good).toBe(true);
    for (const field of task.fields) expect(show(field)).not.toContain('---');
  }
});
