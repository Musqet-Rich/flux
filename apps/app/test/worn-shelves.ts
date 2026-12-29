// Shelves for a page that does not get to the end of what it does. Not a test itself.
import type { Shelf } from '../src/line/shelf.ts';

export interface Shelves {
  shelf: Shelf;
  trial: Shelf;
}

const before = ({ shelf, trial }: Shelves, wait: () => Promise<void>): Shelves => {
  const worn = ({ read, change }: Shelf): Shelf => ({
    read: async () => {
      await wait();
      return read();
    },
    change: async (next) => {
      await wait();
      return change(next);
    },
  });
  return { shelf: worn(shelf), trial: worn(trial) };
};

// After so many uses of the two, the next one waits until it is let go. `held` is when it does.
export const heldAfter = (
  uses: number,
  shelves: Shelves,
): Shelves & { held: Promise<void>; letGo: () => void } => {
  const { promise: held, resolve: holds } = Promise.withResolvers<void>();
  const { promise: free, resolve: letGo } = Promise.withResolvers<void>();
  let left = uses;
  const wait = async (): Promise<void> => {
    left -= 1;
    if (left >= 0) return;
    holds();
    await free;
  };
  return { ...before(shelves, wait), held, letGo };
};
