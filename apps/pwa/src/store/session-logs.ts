import type { FluxEvent } from '@flux/protocol';
import { shallowReactive, toRaw } from 'vue';

import { createSessionLog } from '../client/create-session-log.ts';
import { boxLink } from './box-link.ts';
import { logCache } from './log-cache.ts';
import { logFold } from './log-fold.ts';
import { logRelease } from './log-release.ts';
import { logWindow } from './log-window.ts';
import { pendingComments } from './pending-comments.ts';
import type { StoreInternals } from './store-state.ts';

// Opening a session on the device: the end of the cached log renders first, then a sync brings
// it up to date. And reading back what memory does not hold of it. Kept apart from the store's
// actions so that file stays small.

// How far back one read reaches, unless asked for further.
const pageSize = 4 * logCache.chunkSize;

const open = (i: StoreInternals, session: string): Promise<void> =>
  logRelease.using(i, session, async () => {
    if (!i.logs.has(session)) {
      const pairing = i.pairing;
      const cached = await logCache.load(i, session, logWindow.size);
      // Another daemon opened while the cache was read (ADR 0037): this log is not its to show.
      if (i.pairing !== pairing) return;
      // Two views can open the same session before the cache read settles; the first one wins.
      if (!i.logs.has(session)) {
        const { live, partial } = logRelease.unpark(i, session);
        const last = cached.tail.at(-1)?.seq ?? 0;
        logWindow.add(i, createSessionLog(session, last, partial), cached, live);
      }
    }
    const held = i.logs.get(session);
    if (held !== undefined) await boxLink.syncLog(i, held.log);
  });

// Opens the session the screen is on, letting go of the one it was on.
const show = (i: StoreInternals, session: string): Promise<void> => {
  i.screen = session;
  logRelease.settle(i);
  return open(i, session);
};

// The comments the session's next message takes, its log brought up to date first.
const pendingIds = (i: StoreInternals, session: string): Promise<string[]> =>
  logRelease.using(i, session, async () => {
    await open(i, session);
    const facts = i.state.logs[session]?.facts.list ?? [];
    return [...logFold.run(facts, pendingComments).added.keys()];
  });

// The box's events after `since`, up to `to`.
const fetchRange = async (
  i: StoreInternals,
  session: string,
  since: number,
  to: number,
): Promise<FluxEvent[]> => {
  if (since >= to) return [];
  const { events } = await boxLink.call(i, 'events.sync', { session, since });
  const last = events.at(-1)?.seq ?? to;
  const wanted = events.filter((event) => event.seq > since && event.seq <= to);
  return [...wanted, ...(await fetchRange(i, session, last, to))];
};

// Brings the events before the window into it: back to `to`, or a page of them. Resolves to
// whether asking again may bring more: false when there are none, or they could not be had. The
// cache has them
// unless it was cleared or could not be written, and then the box does.
const older = async (i: StoreInternals, session: string, to?: number): Promise<boolean> => {
  const held = i.logs.get(session);
  const view = i.state.logs[session];
  const first = view?.events[0]?.seq ?? 1;
  if (held === undefined || view === undefined || first <= 1) return false;
  const from = logCache.chunkStart(Math.max(1, Math.min(to ?? first, first - pageSize)));
  const events =
    (await logCache.range(i, held, from, first - 1)) ??
    (await fetchRange(i, session, from - 1, first - 1));
  if (i.state.logs[session] !== view) return false;
  // The window moved meanwhile, so these no longer join on to it.
  if (view.events[0]?.seq !== first) return true;
  if (events.length !== first - from) return false;
  view.events = shallowReactive([...events, ...toRaw(view.events)]);
  return true;
};

// A stopping store writes the cache it still owes (log-cache.ts).
const stop = (i: StoreInternals): void => {
  for (const held of i.logs.values()) logCache.flush(i, held);
};

export const sessionLogs: {
  show: typeof show;
  pendingIds: typeof pendingIds;
  older: typeof older;
  hold: typeof logWindow.hold;
  stop: typeof stop;
} = { show, pendingIds, older, hold: logWindow.hold, stop };
