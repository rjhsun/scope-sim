import { inputsFor } from '../bench/inputs';
import type { Bench } from '../bench/bench';
import { PushButton } from '../bench/button';
import { instant } from '../signals/time';
import { Scope } from './scope';
import type { Command, Inputs } from './scope';
import type { Settings } from './settings';

/** One request for a picture. Settings come along only after a change. */
export interface Request {
  change?: { settings: Settings; bench: Bench };
  commands: Command[];
}

const now = () => instant(performance.now() / 1000);
let scope: Scope | null = null;
let inputs: Inputs = [];
const button = new PushButton();

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const { change, commands } = data;
  if (change) {
    const { settings, bench } = change;
    // A new press starts now. The clock of the page may differ from this one.
    const next = inputsFor(bench, settings.channels, button.update(bench.presses, bench.held, now()));
    // Equal signals keep a slow sweep going.
    if (next.some((signal, i) => signal !== inputs[i])) inputs = next;
    if (scope) scope.set(settings, inputs); else scope = new Scope(settings, inputs, now());
  }
  if (!scope) return;
  for (const command of commands) scope.press(command, now());
  const frame = scope.frame(now());
  const buffers = [...frame.traces ?? [], ...frame.zoom ?? []].flatMap(({ low, high }) => (high ? [low.buffer, high.buffer] : [low.buffer]));
  postMessage(frame, { transfer: buffers });
});
