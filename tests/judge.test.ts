import { describe, expect, test } from 'vitest';
import { CHALLENGES, reveal } from '../src/challenges/challenges';
import { aliasOf, parseSi } from '../src/challenges/judge';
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
    expect(station.check('Sine', freq / 1000, ampl, offset).text).toContain('prefix');
    expect(station.check('Sine', freq, ampl / 2, offset).text).toContain('half');
    expect(station.check('Sine', freq, ampl, 0).text).toContain('AC coupling');
    expect(station.check('Sine', freq, '', offset).text).toBe('Fill in peak to peak.');
    expect(station.check('Sine', 'fast', ampl, offset).text).toContain('1.5k');
    expect(station.check('Sine', freq, ampl, offset).good).toBe(true);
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
    station.connect('Filter', { trim: 0.1 });
    expect(station.check().text).toContain('down');
    station.connect('Filter', { trim: -0.1 });
    expect(station.check().text).toContain('up');
    station.connect('Filter', { trim: 0, ten: false });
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
    expect(reveal(task)).not.toContain('---');
  }
});
