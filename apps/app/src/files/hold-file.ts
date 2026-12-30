import type { HeldFile } from './held-file.ts';
import { heldInMemory } from './held-in-memory.ts';
import { heldOnDisk } from './held-on-disk.ts';

// A phone ends a page that takes much more.
const mostInMemory = 250 * 1_048_576;

// In bytes. Nothing if the browser does not say.
const room = async (): Promise<number | undefined> => {
  try {
    const { quota, usage = 0 } = await navigator.storage.estimate();
    return quota === undefined ? undefined : quota - usage;
  } catch {
    return undefined;
  }
};

// A place in this browser for a file of this size. Nothing if it has none.
export const holdFile = async (size: number): Promise<HeldFile | undefined> => {
  const free = await room();
  const onDisk = free === undefined || free >= size ? await heldOnDisk() : undefined;
  return onDisk ?? (size <= mostInMemory ? heldInMemory() : undefined);
};
