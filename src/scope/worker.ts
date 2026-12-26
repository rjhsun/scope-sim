import { inputsFor } from '../bench/inputs';
import type { Generator } from '../bench/generator';
import { instant } from '../signals/time';
import { Scope } from './scope';
import type { Command, Inputs } from './scope';
import type { Settings } from './settings';

/** One request for a picture. Settings come along only after a change. */
export interface Request {
  change?: { settings: Settings; generator: Generator };
  commands: Command[];
}

const now = () => instant(performance.now() / 1000);
let scope: Scope | null = null;
let inputs: Inputs = [];

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const { change, commands } = data;
  if (change) {
    const next = inputsFor(change.generator, change.settings.channels);
    // Equal signals keep a slow sweep going.
    if (next.some((signal, i) => signal !== inputs[i])) inputs = next;
    if (scope) scope.set(change.settings, inputs); else scope = new Scope(change.settings, inputs, now());
  }
  if (!scope) return;
  for (const command of commands) scope.press(command);
  const frame = scope.frame(now());
  const buffers = (frame.traces ?? []).flatMap(({ low, high }) => (high ? [low.buffer, high.buffer] : [low.buffer]));
  postMessage(frame, { transfer: buffers });
});
