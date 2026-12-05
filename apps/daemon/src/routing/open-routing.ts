import type { DatabaseSync } from 'node:sqlite';

import type { Delivery } from '../delivery/create-delivery.ts';
import { createDelivery } from '../delivery/create-delivery.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { createInboxStore } from './create-inbox-store.ts';
import type { Router, RouterOptions } from './create-router.ts';
import { createRouter } from './create-router.ts';
import { createRoutingMarks } from './create-routing-marks.ts';

// The routing core's stores (ADR 0042 §§ 5, 7, 19), opened together for open-manager-stores.ts:
// the chain managers' inboxes, the router's marks, the router that fills the inboxes, and the
// delivery that empties them into wakes (§§ 7–8).

export interface Routing {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
}

export const openRouting = (
  db: DatabaseSync,
  base: Omit<RouterOptions, 'inbox' | 'marks' | 'newId'>,
): Routing => {
  const inbox = createInboxStore(db, () => new Date());
  const router = createRouter({ ...base, inbox, marks: createRoutingMarks(db) });
  const delivery = createDelivery({ ...base, inbox, db });
  return { inbox, router, delivery };
};
