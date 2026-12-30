import type { HeldFile } from './held-file.ts';
import { heldInMemory } from './held-in-memory.ts';
import { heldOnDisk } from './held-on-disk.ts';

// A phone ends a page that takes much more.
const mostInMemory = 250 * 1_048_576;
// In milliseconds. Storage that works answers in a small part of a second, also on a busy phone. A shorter
// limit could refuse a large file that has room there, and a longer one looks as if nothing happened.
const patience = 5000;

// In bytes. Nothing if the browser does not say.
const room = async (): Promise<number | undefined> => {
  try {
    const { quota, usage = 0 } = await navigator.storage.estimate();
    return quota === undefined ? undefined : quota - usage;
  } catch {
    return undefined;
  }
};

const onDisk = async (size: number, late: AbortSignal): Promise<HeldFile | undefined> => {
  const free = await room();
  return free === undefined || free >= size ? heldOnDisk(late) : undefined;
};

// Nothing also if the browser's storage does not answer. What it opens after that is dropped.
const onDiskInTime = async (size: number): Promise<HeldFile | undefined> => {
  const late = new AbortController();
  const { promise: isLate, resolve } = Promise.withResolvers<null>();
  const opening = onDisk(size, late.signal);
  const timer = setTimeout(() => {
    late.abort();
    resolve(null);
  }, patience);
  const held = (await Promise.race([opening, isLate])) ?? undefined;
  clearTimeout(timer);
  if (held === undefined) void opening.then((file) => file?.drop());
  return held;
};

// A place in this browser for a file of this size. Nothing if it has none.
export const holdFile = async (size: number): Promise<HeldFile | undefined> => {
  const held = await onDiskInTime(size);
  return held ?? (size <= mostInMemory ? heldInMemory() : undefined);
};
