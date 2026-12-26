import type { Trace } from '../scope/record';
import type { Settings } from '../scope/settings';
import { addTraces } from './screen';

/** Everything that shapes a trace. An old trace no longer fits the screen once one of these changes. */
const shape = ({ channels, tdiv, delay, memory, acquire, math }: Settings) => JSON.stringify([channels, tdiv, delay, memory, acquire, math]);

/** The old traces that Persistence keeps on the screen. */
export class History {
  private readonly canvas = document.createElement('canvas');
  /** What the traces on the canvas belong to, and what the next frame belongs to. Empty while Persistence is off. */
  private held = '';
  private next = '';
  private clears = 0;

  /** The scope was asked for a frame with new settings or for an empty screen. Frames before that one still belong to the old settings. */
  expect(settings: Settings, clear: boolean): void {
    if (clear) this.clears++;
    this.next = settings.display.persist ? `${this.clears} ${shape(settings)}` : '';
  }

  /** Add the traces of the frame that was asked for last. */
  add(traces: Trace[], density: number): void {
    const { canvas, held, next } = this;
    if (held !== next) canvas.width = 0;
    this.held = next;
    if (next) addTraces(canvas, density, traces);
  }

  get picture(): HTMLCanvasElement | null {
    return this.held ? this.canvas : null;
  }
}
