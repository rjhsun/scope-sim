import { between, later } from '../signals/time';
import type { Instant } from '../signals/time';

/** One push of the button. up is null while a finger still holds it. */
export interface Push {
  down: Instant;
  up: Instant | null;
}

/** The shortest push and the shortest pause of a finger, in seconds. */
const SHORTEST = 0.05;
/** The longest record reaches back less than this. */
const MEMORY = 20;

const latest = (a: Instant, b: Instant): Instant => (between(a, b) > 0 ? b : a);

/** Turns a count of presses into moments on the clock of the scope. Nothing that has already happened changes. */
export class PushButton {
  private seen = 0;
  private pushes: readonly Push[] = [];

  /** The latest pushes, after so many presses in all. */
  update(presses: number, held: boolean, now: Instant): readonly Push[] {
    const release = (push: Push): Push => ({ ...push, up: push.up ?? latest(now, later(push.down, SHORTEST)) });
    if (presses < this.seen) this.seen = presses;
    if (this.seen < presses) this.pushes = this.pushes.filter(({ up }) => !up || between(up, now) < MEMORY);
    for (; this.seen < presses; this.seen++) {
      const before = this.pushes.map(release);
      const last = before.at(-1)?.up;
      this.pushes = [...before, { down: last ? latest(now, later(last, SHORTEST)) : now, up: null }];
    }
    if (!held && this.pushes.at(-1)?.up === null) this.pushes = this.pushes.map(release);
    return this.pushes;
  }
}
