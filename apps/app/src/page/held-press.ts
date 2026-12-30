import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

const longEnough = 500;
// In pixels. A finger is never quite still, and one that moves on is after something else.
const [still, near] = [12, 48];

interface At {
  clientX: number;
  clientY: number;
}

// A press that is held. It counts once it is let go, so that what it will do can be said before,
// and moving away calls it off.
export class HeldPress {
  readonly #isLong = watched(false);
  readonly isLong: Watched<boolean> = this.#isLong;
  #from: At | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #wasLong = false;

  down(from: At): void {
    this.forget();
    this.#from = from;
    this.#timer = setTimeout(() => {
      this.#wasLong = true;
      this.#isLong.set(true);
    }, longEnough);
  }

  move({ clientX, clientY }: At): void {
    if (this.#from === undefined) return;
    const far = Math.hypot(clientX - this.#from.clientX, clientY - this.#from.clientY);
    if (far > (this.#isLong.now() ? near : still)) this.#end();
  }

  // Whether it was long, and is still meant.
  up(): boolean {
    const isMeant = this.#isLong.now();
    this.#end();
    return isMeant;
  }

  readonly cancel = (): void => {
    this.#end();
  };

  // Its click, and those after it, are ordinary ones.
  forget(): void {
    this.#end();
    this.#wasLong = false;
  }

  // Whether the click that a browser makes of a press belongs to a long one, also of one that was
  // called off. One from the keyboard has no `detail`.
  isItsClick({ detail }: { detail: number }): boolean {
    return detail !== 0 && this.#wasLong;
  }

  #end(): void {
    clearTimeout(this.#timer);
    this.#from = undefined;
    if (this.#isLong.now()) this.#isLong.set(false);
  }
}
