import type { QueueItem } from '@flux/protocol';

import type { ReportEntry } from './reports-of.ts';

type Names = NonNullable<QueueItem['reports']>;

interface Known {
  // Whether no Director was given it, so that it has to be shown to count as given.
  readonly isNew: (id: string) => boolean;
  readonly isShown: (id: string) => boolean;
}

// What the item with the handover names of one session, by all of its reports that this manager was not
// given, the oldest first. Those that a former Director was given are dealt with by "up to and including".
// It never passes one that is new and was not shown: that one waits, and whatever is behind it is named
// one by one (6-director, 3.1).
export const namesWith = (all: readonly ReportEntry[], { isNew, isShown }: Known): Names => {
  const ids = all.map(({ body }) => body.id);
  const waits = ids.findIndex((id) => isNew(id) && !isShown(id));
  const before = waits === -1 ? ids : ids.slice(0, waits);
  const behind = ids.slice(before.length).filter((id) => !isNew(id) || isShown(id));
  const last = before.at(-1);
  const hasOld = before.some((id) => !isNew(id));
  return [
    ...(hasOld && last !== undefined ? [{ id: last, upTo: true }] : before.map((id) => ({ id }))),
    ...behind.map((id) => ({ id })),
  ];
};
