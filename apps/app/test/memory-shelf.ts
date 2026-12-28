// A shelf that copies what it is given, as IndexedDB does. Not a test itself.
import type { Shelf } from '../src/line/shelf.ts';

export class MemoryShelf implements Shelf {
  value: unknown;
  // As a disk that is full, or a browser that takes nothing.
  isBroken = false;
  changes = 0;

  read = async (): Promise<unknown> => {
    await Promise.resolve();
    if (this.isBroken) throw new Error('broken');
    return structuredClone(this.value);
  };

  change = async (next: (now: unknown) => unknown): Promise<unknown> => {
    await Promise.resolve();
    if (this.isBroken) throw new Error('broken');
    this.value = structuredClone(next(structuredClone(this.value)));
    this.changes += 1;
    return structuredClone(this.value);
  };
}
