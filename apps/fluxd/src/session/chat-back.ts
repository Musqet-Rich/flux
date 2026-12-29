import type { KnownEntry } from '@flux/protocol';
import { entry, entryKinds } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

// All that the chat of a session shows, the newest first. A page of it is read from the log only
// when somebody gets that far.
export const chatBack = (log: LogStore, session: string): Iterable<KnownEntry> => {
  const pageBefore = (before?: { log: string; seq: number }): KnownEntry[] => {
    const page = log.page({ session, seen: {}, ...(before && { before }) });
    if (typeof page === 'string') return [];
    return page.entries
      .map((text) => entry.read(text))
      .flatMap((reading) => (reading.ok && reading.value.type === 'entry' ? [reading.value] : []))
      .filter((one) => entryKinds.understands(one));
  };
  return {
    *[Symbol.iterator](): Generator<KnownEntry> {
      let page = pageBefore();
      while (page.length > 0) {
        yield* page.toReversed();
        page = pageBefore(page[0]);
      }
    },
  };
};
