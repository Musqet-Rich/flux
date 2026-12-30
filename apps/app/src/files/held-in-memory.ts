import type { HeldFile } from './held-file.ts';

// A file in the memory of the browser, for one that has no storage for it.
export const heldInMemory = (): HeldFile => {
  let parts: Blob[] = [];
  return {
    add: (part) => {
      parts.push(new Blob([part]));
      return Promise.resolve();
    },
    whole: () => Promise.resolve(new Blob(parts)),
    drop: () => {
      parts = [];
      return Promise.resolve();
    },
  };
};
