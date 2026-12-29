// A shelf that copies what it is given, as IndexedDB does. Not a test itself.
import type { Shelf } from '../src/line/shelf.ts';
import { webkitFault } from './webkit-fault.ts';

export class MemoryShelf implements Shelf {
  value: unknown;
  // As a disk that is full, or a browser that takes nothing.
  isBroken = false;
  // As WebKit does.
  losesKeys = false;
  changes = 0;

  read = async (): Promise<unknown> => {
    await Promise.resolve();
    if (this.isBroken) throw new Error('broken');
    return this.#given();
  };

  change = async (next: (now: unknown) => unknown): Promise<unknown> => {
    await Promise.resolve();
    if (this.isBroken) throw new Error('broken');
    const now = this.#given();
    const value = next(now);
    if (value !== now) this.value = structuredClone(value);
    this.changes += 1;
    return value;
  };

  #given(): unknown {
    const value: unknown = structuredClone(this.value);
    return this.losesKeys ? webkitFault(value) : value;
  }
}
