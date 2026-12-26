import { describe, expect, test } from 'vitest';
import { defaults, detail } from '../src/scope/settings';
import type { Settings } from '../src/scope/settings';
import { pulses, sine } from '../src/signals/wave';
import { Lab, at, plain, settingsOf } from './lab';

describe('Zoom', () => {
  const wave = plain(sine(2, 1000));
  const zoomTo = (tdiv: number, delay = 0) => (s: Settings) => { s.zoom = { on: true, tdiv, delay }; };

  test('the zoomed part stays inside the screen', () => {
    const settings = defaults();
    settings.zoom = { on: false, tdiv: 2e-5, delay: 1 };
    expect(detail(settings)).toBe(settings);
    settings.zoom.on = true;
    expect(detail(settings).tdiv).toBe(2e-5);
    expect(detail(settings).delay).toBeCloseTo(4e-4, 12);
    settings.zoom.delay = -1;
    expect(detail(settings).delay).toBeCloseTo(-4e-4, 12);
    settings.zoom.tdiv = 1;
    expect(detail(settings)).toMatchObject({ tdiv: 1e-4, delay: 0 });
  });

  test('it spreads out a stopped record and leaves the sweep alone', () => {
    const lab = new Lab(wave);
    lab.run(1);
    lab.scope.press('stop');
    lab.run(0.1);
    const before = [...lab.traces[0]!.low];
    lab.change(zoomTo(1e-5, 2.5e-4));
    const frame = lab.run(0.03, 1);
    expect(frame.mode).toBe('stop');
    expect([...lab.traces[0]!.low]).toEqual(before);
    // The screen is 100 µs wide now, around the top of the sine.
    expect(at(frame.zoom![0]!, 0.5)).toBeCloseTo(2, 1);
    expect(at(frame.zoom![0]!, 0)).toBeCloseTo(2 * Math.sin(0.4 * Math.PI), 1);
    lab.change((s) => { s.zoom.on = false; });
    expect(lab.run(0.03, 1).zoom).toBeNull();
  });

  test('readings come from the zoomed part, or from the screen when the part holds too little', () => {
    const lab = new Lab(plain(pulses({ period: 1e-3, width: 5e-4, low: 0, high: 3, rise: 1e-6 })), (s) => {
      s.tdiv = 5e-4;
      s.trigger.level = 1.5;
      s.measures = (['Rise time', 'Minimum', 'Frequency'] as const).map((type) => ({ type, source: 0, to: null }));
      zoomTo(1e-6)(s);
    });
    const read = () => lab.run(1).readings.map(({ value }) => value);
    const [rise, , frequency] = read();
    expect(rise! / 1e-6).toBeCloseTo(1, 1);
    expect(frequency! / 1000).toBeCloseTo(1, 3);
    // Far from the edge, the part shows only the top of the pulse.
    lab.change((s) => { s.zoom.delay = 2.5e-4; });
    expect(read()[1]).toBeCloseTo(3, 0);
    lab.change((s) => { s.zoom.on = false; });
    expect(read()[1]).toBeCloseTo(0, 0);
  });

  test('math zooms along, but a spectrum does not', () => {
    const lab = new Lab(wave, (s) => { zoomTo(2e-5)(s); s.memory = 1e4; s.math.op = 'A + B'; });
    const shown = () => { lab.scope.press('stop'); lab.run(0.1); lab.change((s) => { s.zoom.tdiv *= 0.5; }); return lab.run(0.03, 1).zoom!.some(({ channel }) => channel === 4); };
    lab.run(0.2);
    expect(shown()).toBe(true);
    lab.change((s) => { s.math.op = 'FFT'; });
    lab.scope.press('run');
    lab.run(0.2);
    expect(shown()).toBe(false);
    expect(lab.traces.some(({ channel }) => channel === 4)).toBe(true);
  });

  test('Auto Scale turns it off', () => {
    const lab = new Lab(wave, zoomTo(2e-5));
    lab.scope.press('scale');
    expect(settingsOf(lab.run(0.03).scaled).zoom.on).toBe(false);
  });
});
