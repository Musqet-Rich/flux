import type { Entry, KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { Steps } from './steps.ts';
import { stored } from './stored.ts';

// Most who ask need only the first or the second.
const first = 2;
const most = 64;

type Rows = readonly Record<string, unknown>[];

// Entries that are read a few at a time, more each time, and only when somebody gets that far. `read` gives so many
// rows after so many.
export const byFew = (
  run: Steps['run'],
  read: (count: number, after: number) => Rows,
): Iterable<KnownEntry> => {
  const few = (count: number, after: number): Entry[] =>
    run(() => read(count, after).map((row) => stored.sound(row)));
  return {
    *[Symbol.iterator]() {
      let after = 0;
      for (let count = first; ; count = Math.min(2 * count, most)) {
        const all = few(count, after);
        yield* all.filter((one) => entryKinds.understands(one));
        if (all.length < count) return;
        after += count;
      }
    },
  };
};
