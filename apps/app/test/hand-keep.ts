// A device that takes files, and a browser that holds them meanwhile. Not a test itself.
import type { HeldFile } from '../src/files/held-file.ts';
import { heldInMemory } from '../src/files/held-in-memory.ts';
import type { KeepFile } from '../src/files/keep-file.ts';

export class HandKeep {
  readonly saved: { blob: Blob; name: string }[] = [];
  // How many files the browser holds now, and for how large a one it was asked.
  held = 0;
  readonly sizes: number[] = [];
  // Whether it has room for one.
  hasPlace = true;
  // What goes wrong with a part, if something does.
  fault: Error | undefined;
  // Whether the person takes the file, when asked.
  isTaken = true;
  readonly keep: KeepFile;

  constructor(needsPress = false) {
    const save = (blob: Blob, name: string): void => {
      this.saved.push({ blob, name });
    };
    this.keep = {
      needsPress,
      save,
      ask: (blob, name) => {
        if (this.isTaken) save(blob, name);
        return Promise.resolve(this.isTaken);
      },
      lasts: () => 1000,
    };
  }

  readonly hold = (size: number): Promise<HeldFile | undefined> => {
    this.sizes.push(size);
    const none: HeldFile | undefined = undefined;
    if (!this.hasPlace) return Promise.resolve(none);
    const file = heldInMemory();
    this.held += 1;
    let isHeld = true;
    return Promise.resolve({
      add: (part) => (this.fault === undefined ? file.add(part) : Promise.reject(this.fault)),
      whole: file.whole,
      drop: () => {
        if (isHeld) this.held -= 1;
        isHeld = false;
        return file.drop();
      },
    });
  };
}
