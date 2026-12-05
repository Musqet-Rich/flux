import type { DatabaseSync } from 'node:sqlite';

import type { Delivery } from '../delivery/create-delivery.ts';
import { createDelivery } from '../delivery/create-delivery.ts';
import { createHoldStore } from '../hold/create-hold-store.ts';
import type { Holds, HoldsOptions } from '../hold/create-holds.ts';
import { createHolds } from '../hold/create-holds.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { createInboxStore } from './create-inbox-store.ts';
import type { Router, RouterOptions } from './create-router.ts';
import { createRouter } from './create-router.ts';
import { createRoutingMarks } from './create-routing-marks.ts';
import { createPushFold } from './create-push-fold.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { digestFlush } from './digest-flush.ts';

// The routing core's stores (ADR 0042 §§ 5, 7, 19), opened together for open-manager-stores.ts:
// the chain managers' inboxes, the router's marks, the router that fills the inboxes, the
// delivery that empties them into wakes (§§ 7–8), flushing digests as they come due (§ 6), and
// the operator holds (§ 5), which the router's quiet test and delivery's gate read. Router and
// delivery send entries to the phone (§§ 10, 15) through one fold, so escalations from either
// within a minute go as one follow-up. A hold's end writes its notes through the router, tells the
// idle lane, and lets delivery try again.

export interface Routing {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
  holds: Holds;
}

export const openRouting = (
  db: DatabaseSync,
  base: Omit<RouterOptions, 'inbox' | 'marks' | 'newId' | 'fold'>,
): Routing => {
  const inbox = createInboxStore(db, () => new Date());
  // A daemon start drops the held writes a folded push waited on, so no entry stays held (§ 20).
  inbox.release(null, false);
  const fold = createPushFold();
  const marks = createRoutingMarks(db);
  const after: { ended: HoldsOptions['ended'] } = { ended: () => {} };
  const holds = createHolds({
    ...base,
    store: createHoldStore(db),
    marks,
    ended: (session, notes) => {
      after.ended(session, notes);
    },
  });
  // The router reads delivery's storm flush (§ 11) for § 6's "nothing due"; called only later.
  const stormDue = (manager: string): boolean => delivery.stormDue(manager);
  const router = createRouter({ ...base, inbox, marks, stormDue, fold, held: holds.held });
  const tree = () => treeIndex(base.sessions);
  const flush = digestFlush({ ...base, inbox, tree, now: Date.now });
  const delivery = createDelivery({ ...base, inbox, db, flush, fold, hold: holds.pass });
  after.ended = (session, notes) => {
    router.note(session, notes);
    router.quietChanged(session);
    delivery.holdEnded(session);
  };
  return { inbox, router, delivery, holds };
};
