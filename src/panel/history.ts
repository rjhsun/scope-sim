import type { Trace } from '../scope/record';
import type { Settings } from '../scope/settings';
import { addTraces, areasOf } from './screen';

/** Everything that shapes a trace. An old trace no longer fits the screen once one of these changes. */
const shape = ({ channels, tdiv, delay, zoom, memory, acquire, math }: Settings, areas: ReturnType<typeof areasOf>) => JSON.stringify([channels, tdiv, delay, zoom, memory, acquire, math, areas]);

/** The old traces that Persistence keeps on the screen. */
export class History {
  private readonly canvas = document.createElement('canvas');
  /** What the traces on the canvas belong to, and what the next frame belongs to. Empty while Persistence is off. */
  private held = '';
  private next = '';
  private clears = 0;
  private areas: ReturnType<typeof areasOf> | null = null;

  /** The scope was asked for a frame with new settings or for an empty screen. Frames before that one still belong to the old settings. */
  expect(settings: Settings, clear: boolean): void {
    if (clear) this.clears++;
    this.areas = areasOf(settings);
    this.next = settings.display.persist ? `${this.clears} ${shape(settings, this.areas)}` : '';
  }

  /** Add the traces of the frame that was asked for last. */
  add(traces: Trace[], zoom: Trace[] | null, density: number): void {
    const { canvas, held, next, areas } = this;
    if (held !== next) canvas.width = 0;
    this.held = next;
    if (next && areas) addTraces(canvas, density, areas, traces, zoom);
  }

  get picture(): HTMLCanvasElement | null {
    return this.held ? this.canvas : null;
  }
}
