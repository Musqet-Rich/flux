import type { Entry, Hole, KnownEntry, QueueItem } from '@flux/protocol';
import { entryKinds, stamps } from '@flux/protocol';

type QueueEntry = Extract<KnownEntry, { kind: 'queue' }>;

const queued = (entries: readonly (Entry | Hole)[]): QueueEntry[] =>
  entries.flatMap((one) =>
    one.type === 'entry' && entryKinds.understands(one) && one.kind === 'queue' ? [one] : [],
  );

const isOpen = ({ status }: QueueItem): boolean => status === 'waiting' || status === 'held';

// What waits or is held in one session, in the order it will run (1-log, 3.3). The box gives the
// order, whole each time, and nobody up here works it out. The texts come as entries.
export interface SessionQueue {
  // The same list until something changes.
  list: () => readonly QueueItem[];
  // New ones, live or in a page, among any others. An older version of what is held changes nothing, and one that is
  // not in the order is not shown before it is.
  add: (entries: readonly (Entry | Hole)[]) => void;
  // The ids of all of them, in place of the order there was.
  order: (ids: readonly string[]) => void;
  // Those the order names whose entry never came.
  missing: () => string[];
}

// Starts with the queue beside a page, which is in order.
export const sessionQueue = (page: readonly (Entry | Hole)[]): SessionQueue => {
  // Also those that are over, so that an older version that comes late brings nothing back.
  const held = new Map<string, QueueEntry>();
  let order: readonly string[] = queued(page).map(({ body }) => body.id);
  let list: readonly QueueItem[] = [];

  const makeList = (): void => {
    list = order.flatMap((id) => {
      const body = held.get(id)?.body;
      return body !== undefined && isOpen(body) ? [body] : [];
    });
  };

  const add = (entries: readonly (Entry | Hole)[]): void => {
    const fresh = queued(entries).filter((one) => {
      const before = held.get(one.body.id);
      const isNewer = before === undefined || stamps.byForce(one, before) > 0;
      if (isNewer) held.set(one.body.id, one);
      return isNewer;
    });
    if (fresh.length > 0) makeList();
  };

  add(page);
  return {
    list: () => list,
    add,
    order: (ids) => {
      order = ids;
      makeList();
    },
    missing: () => order.filter((id) => !held.has(id)),
  };
};
