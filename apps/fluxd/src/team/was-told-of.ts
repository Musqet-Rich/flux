import { fluxItem, type QueueItem } from '@flux/protocol';

import { firstOf } from '../first-of.ts';
import type { LogStore } from '../log/log-store.ts';

// When this session was last given such a thing, as a stamp: that says which of two entries came first,
// whatever the clocks say.
const lastGiven = (log: LogStore, session: string, is: (item: QueueItem) => boolean): number =>
  firstOf(log.newest('queue', session), ({ body }) => body.status === 'given' && is(body))?.stamp ??
  0;

// Whether the Director was told that this Lead gets nothing, and the Lead got nothing since.
export const wasToldOf = (log: LogStore, director: string, lead: string): boolean => {
  const told = lastGiven(log, director, ({ stuck }) => (stuck ?? []).some(({ id }) => id === lead));
  return told > lastGiven(log, lead, (one) => one.onlyToKnow !== true && !fluxItem.isOfUpdate(one));
};
