import { createSessionLog } from '../client/create-session-log.ts';
import { boxLink } from './box-link.ts';
import { logCache } from './log-cache.ts';
import { logFold } from './log-fold.ts';
import { pendingComments } from './pending-comments.ts';
import type { StoreInternals } from './store-state.ts';

// Opening a session on the device: the cached log renders first, then a sync brings it up to
// date. Kept apart from the store's actions so that file stays small.

const open = async (i: StoreInternals, session: string): Promise<void> => {
  const existing = i.logs.get(session);
  if (existing !== undefined) return boxLink.syncLog(i, existing);
  const pairing = i.pairing;
  const log = createSessionLog(session, await logCache.load(i, session));
  const facts = await logCache.loadFacts(i, session, log.lastSeq());
  // Another daemon opened while the cache was read (ADR 0037): this log is not its to show.
  if (i.pairing !== pairing) return;
  // Two views can open the same session before the cache read settles; the first one wins.
  const raced = i.logs.get(session);
  if (raced !== undefined) return boxLink.syncLog(i, raced);
  i.logs.set(session, log);
  logCache.publish(i, log, facts);
  return boxLink.syncLog(i, log);
};

// The comments the session's next message takes, as far as the device has read its log.
const pendingIds = (i: StoreInternals, session: string): string[] => {
  const facts = i.state.logs[session]?.facts.list ?? [];
  return [...logFold.run(facts, pendingComments).added.keys()];
};

// A stopping store writes the cache it still owes (log-cache.ts).
const stop = (i: StoreInternals): void => {
  logCache.flushWrites(i);
};

export const sessionLogs: {
  open: typeof open;
  pendingIds: typeof pendingIds;
  stop: typeof stop;
} = { open, pendingIds, stop };
