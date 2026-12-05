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

// The routing core's stores (ADR 0042 §§ 5, 7, 19), opened together for open-manager-stores.ts:
// the chain managers' inboxes, the router's marks, the router that fills the inboxes, the
// delivery that empties them into wakes (§§ 7–8), and the operator holds (§ 5), which the
// router's quiet test and delivery's gate read. A hold's end writes its notes through the router,
// tells the idle lane, and lets delivery try again.

export interface Routing {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
  holds: Holds;
}

export const openRouting = (
  db: DatabaseSync,
  base: Omit<RouterOptions, 'inbox' | 'marks' | 'newId'>,
): Routing => {
  const inbox = createInboxStore(db, () => new Date());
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
  const router = createRouter({ ...base, inbox, marks, held: holds.held });
  const delivery = createDelivery({ ...base, inbox, db, hold: holds.gate });
  after.ended = (session, notes) => {
    router.note(session, notes);
    router.quietChanged(session);
    delivery.holdEnded(session);
  };
  return { inbox, router, delivery, holds };
};
