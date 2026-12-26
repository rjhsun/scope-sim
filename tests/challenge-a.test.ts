import { at } from './lab';
import { solves } from './station';

solves(1, (station) => {
  station.connect('Filter', { tip: 'comp', clip: 'comp-gnd' });
  station.task.prepare!(station.bench, station.settings);
  Object.assign(station.settings, { tdiv: 1e-4 });
  Object.assign(station.settings.channels[0]!, { scale: 0.05, pos: -2 });
  station.settings.trigger.level = 0.125;
  for (let i = 0; i < 3; i++) {
    station.run(0.2);
    const [trace] = station.traces;
    const mean = (from: number, to: number) => { let sum = 0; for (let k = 0; k < 40; k++) sum += at(trace!, from + ((to - from) * k) / 40); return sum / 40; };
    // The top right after the edge against the same top later on.
    const probe = station.bench.probes[0]!;
    probe.trim = Math.round((probe.trim - (mean(0.501, 0.506) - mean(0.85, 0.95)) / 5) * 100) / 100;
  }
  return [];
});

solves(2, (station) => {
  station.connect('Mystery', { tip: 'm-a', clip: 'm-g1' });
  station.autoScale();
  const [freq, offset, rough] = [station.read('Frequency'), station.read('Mean'), station.read('Peak to peak')];
  // A wave that is small beside its offset fills the screen only with AC coupling.
  Object.assign(station.settings.channels[0]!, { coupling: 'AC', pos: 0, scale: Math.max(2e-3, rough / 10 / 6) });
  station.settings.trigger.level = 0;
  const [peaks, power] = [station.read('Peak to peak'), station.read('AC RMS')];
  const crest = power / (peaks / 2);
  return [crest > 0.85 ? 'Square' : crest > 0.63 ? 'Sine' : 'Triangle', freq, peaks, offset];
});
