import { solves } from './station';

solves(5, (station) => {
  station.connect('Filter', { tip: 'f-in', clip: 'f-g1' }, { tip: 'f-rc', clip: 'f-g2' });
  const { settings } = station;
  settings.channels.forEach((channel, i) => Object.assign(channel, { on: i < 2, scale: 0.05 }));
  const tune = (freq: number) => { station.bench = { ...station.bench, generator: { ...station.bench.generator, freq } }; settings.tdiv = 0.25 / freq; };
  let cutoff = 5000;
  for (let i = 0; i < 3; i++) {
    tune(cutoff);
    const share = station.read('AC RMS', 1) / station.read('AC RMS', 0);
    cutoff /= Math.sqrt(1 / share ** 2 - 1);
  }
  tune(Number(/[\d.]+/.exec(station.task.fields[1]!.label)![0]) * (station.task.fields[1]!.label.includes('kHz') ? 1000 : 1));
  return [cutoff, station.read('Phase', 0, 1)];
});
