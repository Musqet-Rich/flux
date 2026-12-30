import type { KnownEntry, Place } from '@flux/protocol';
import { entry, entryKinds } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

// All that the chat of a session shows, the newest first, or what is before a place. A page of it is read
// from the log only when somebody gets that far.
export const chatBack = (
  log: Pick<LogStore, 'page'>,
  session: string,
  start?: Place,
): Iterable<KnownEntry> => {
  const pageBefore = (before?: Place): KnownEntry[] => {
    const page = log.page({ session, seen: {}, ...(before && { before }) });
    if (typeof page === 'string') return [];
    return page.entries
      .map((text) => entry.read(text))
      .flatMap((reading) => (reading.ok && reading.value.type === 'entry' ? [reading.value] : []))
      .filter((one) => entryKinds.understands(one));
  };
  return {
    *[Symbol.iterator](): Generator<KnownEntry> {
      let page = pageBefore(start);
      while (page.length > 0) {
        yield* page.toReversed();
        page = pageBefore(page[0]);
      }
    },
  };
};
