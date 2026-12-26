import { crossings, solves } from './station';

solves(6, (station) => {
  station.connect('Digital', { tip: 'd-data', clip: 'd-g3' });
  const { settings } = station;
  Object.assign(settings.channels[0]!, { scale: 0.1 });
  Object.assign(settings.trigger, { slope: 'Falling', level: 0.165, holdoff: 9e-4 });
  Object.assign(settings, { tdiv: 8e-5, delay: 3.9e-4 });
  station.run(0.1);
  const edges = crossings(station, 0.165);
  // Look closer at the narrowest pulse.
  const [narrow] = edges.slice(1).map((time, i) => ({ start: edges[i]!, width: time - edges[i]! })).sort((a, b) => a.width - b.width);
  Object.assign(settings, { tdiv: narrow!.width / 4, delay: narrow!.start + narrow!.width / 2 });
  station.run(0.1);
  const [from, to] = crossings(station, 0.165);
  return [to! - from!];
});

solves(7, (station) => {
  station.connect('Digital', { tip: 'd-btn', clip: 'd-g5' });
  const { settings } = station;
  Object.assign(settings.channels[0]!, { scale: 0.1 });
  Object.assign(settings.trigger, { slope: 'Falling', level: 0.15, mode: 'Normal' });
  Object.assign(settings, { tdiv: 5e-4, delay: 2e-3 });
  station.run(0.05);
  station.scope!.press('single');
  // The scope first fills the part of its memory before the trigger.
  station.run(0.05);
  station.bench = { ...station.bench, presses: 1, held: true };
  station.run(0.2);
  const edges = crossings(station, 0.165);
  return [edges.at(-1)! - edges[0]!];
});
