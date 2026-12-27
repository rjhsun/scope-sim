import { expect, test } from 'vitest';
import { defaults, moveTo, rescale } from '../src/scope/settings';
import { later } from '../src/signals/time';
import { levels, sine, steady, sum } from '../src/signals/wave';
import { Lab, at, plain, range, settingsOf } from './lab';

const channel = (scale: number, pos: number) => ({ ...defaults().channels[0]!, scale, pos });

test('0 V moves as far as the range of each scale', () => {
  for (const [scale, volts] of [[2e-3, 1], [0.05, 1], [0.1, 8], [0.5, 20], [2, 20], [5, 100]] as const) {
    const each = channel(scale, 0);
    moveTo(each, -1e6);
    expect(each.pos * scale).toBeCloseTo(-volts, 9);
  }
});

test('a new scale spreads out from 0 V, or from the edge that 0 V lies beyond', () => {
  const near = channel(1, -3);
  rescale(near, 0.1);
  expect(near.pos).toBe(-3);
  // 2 V sits at the bottom edge and stays there.
  const far = channel(1, -6);
  rescale(far, 0.2);
  expect(-4 - far.pos).toBeCloseTo(2 / 0.2, 9);
  rescale(far, 1);
  expect(far.pos).toBeCloseTo(-6, 9);
});

test('DC coupling shows a small ripple on a large voltage', () => {
  // 5 V through a 10x probe.
  const lab = new Lab(plain(sum(steady(0.5), sine(5e-3, 1e5))), (s) => {
    s.tdiv = 5e-6;
    s.channels[0]!.scale = 2e-3;
    moveTo(s.channels[0]!, -250);
    s.trigger.level = 0.5;
  });
  expect(lab.run(0.2).state).toBe('Triggered');
  expect(Math.abs(range(lab.traces[0]!) - 5)).toBeLessThan(0.8);
  expect(Math.abs(at(lab.traces[0]!, 0.5))).toBeLessThan(0.5);
});

test('Auto Scale picks a level that the knob can reach', () => {
  const lab = new Lab(plain(sum(sine(1, 12345), steady(0.1234))));
  lab.scope.press('scale');
  const { channels, trigger } = settingsOf(lab.scope.frame(lab.time).scaled);
  const steps = trigger.level / (channels[0]!.scale / 20);
  expect(steps).toBeCloseTo(Math.round(steps), 6);
});

test('Single after a rest waits for a new event', () => {
  const lab = new Lab(plain(steady(0)), (s) => { s.trigger.mode = 'Normal'; s.trigger.level = 1.5; });
  lab.run(0.2);
  lab.scope.press('stop');
  lab.run(0.1);
  // The event passes while nobody asks the stopped scope for a frame.
  lab.signal = plain(levels([[0, 0], [2e-5, 3]], 1e-7, { before: 0, start: later(lab.time, 1) }));
  lab.change(() => {});
  lab.time = later(lab.time, 60);
  lab.scope.press('single', lab.time);
  expect(lab.run(1).state).toBe('Wait');
});
