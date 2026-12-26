import { solves } from './station';

solves(8, (station) => {
  station.connect('Digital', { tip: 'd-flag', clip: 'd-g4' });
  const { settings } = station;
  Object.assign(settings.channels[0]!, { scale: 0.1, pos: -1.65 });
  Object.assign(settings.trigger, { type: 'Pulse width', width: 2e-7, level: 0.165, mode: 'Normal' });
  settings.tdiv = 5e-8;
  return [station.read('+ Width')];
});

solves(9, (station) => {
  station.connect('Mystery', { tip: 'm-b', clip: 'm-g2' });
  const { settings } = station;
  settings.tdiv = 1e-3;
  Object.assign(settings.channels[0]!, { scale: 0.05 });
  Object.assign(settings.math, { op: 'FFT', span: 5e4, center: 2.5e4, window: 'Flat top', top: 10 });
  station.run(0.2);
  const { low, step } = station.traces.find(({ channel }) => channel === 4)!;
  const tallest = (skip: number | null) => low.reduce((best, value, i) => ((skip === null || Math.abs(i - skip) * step * 5e4 > 1500) && i * step * 5e4 > 5000 && value > low[best]! ? i : best), 0);
  const large = tallest(null);
  const small = tallest(large);
  return [small * step * 5e4, (low[large]! - low[small]!) * settings.math.db];
});
solves(10, (station) => {
  station.connect('Mystery', { tip: 'm-c', clip: 'm-g3' });
  Object.assign(station.settings.channels[0]!, { scale: 0.05 });
  station.settings.tdiv = 5e-8;
  return [station.read('Frequency')];
});
