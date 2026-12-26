import { solves } from './station';

solves(3, (station) => {
  station.connect('Power', { tip: 'p-rail', spring: true, ten: false });
  station.settings.tdiv = 5e-6;
  Object.assign(station.settings.channels[0]!, { ratio: 1, coupling: 'AC', limit: true, scale: 0.02 });
  Object.assign(station.settings.acquire, { mode: 'Average', count: 16 });
  station.run(0.3, 10);
  return [station.read('Peak to peak')];
});

solves(4, (station) => {
  station.connect('Digital', { tip: 'd-pwm', spring: true });
  Object.assign(station.settings.channels[0]!, { scale: 0.1, pos: -1.65 });
  station.settings.trigger.level = 0.165;
  station.settings.tdiv = 1e-7;
  const first = station.read('Rise time');
  station.settings.tdiv = first / 2;
  return [station.read('Rise time')];
});
