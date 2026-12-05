import type { DatabaseSync } from 'node:sqlite';

import type { Delivery } from '../delivery/create-delivery.ts';
import { createDelivery } from '../delivery/create-delivery.ts';
import { restartPause } from '../delivery/restart-pause.ts';
import { settleRestart } from '../delivery/settle-restart.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { createInboxStore } from './create-inbox-store.ts';
import type { Router, RouterOptions } from './create-router.ts';
import { createRouter } from './create-router.ts';
import { createRoutingMarks } from './create-routing-marks.ts';
import { createPushFold } from './create-push-fold.ts';
import { digestFlush } from './digest-flush.ts';
import { treeIndex } from '../tree/tree-index.ts';

// The routing core's stores (ADR 0042 §§ 5, 7, 19), opened together for open-manager-stores.ts:
// the chain managers' inboxes, the router's marks, the router that fills the inboxes, and the
// delivery that empties them into wakes (§§ 7–8), flushing digests as they come due (§ 6). Both
// send entries to the phone (§§ 10, 15) through one fold, so escalations from either within a
// minute go as one follow-up. Also a start's routing work with the deliveries pause it may set
// (§ 12).

export interface Routing {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
  // § 12's deliveries pause, for anything else that must wait on it (`paused`).
  pause: ReturnType<typeof restartPause>;
  restart: ReturnType<typeof settleRestart>;
}

export const openRouting = (
  db: DatabaseSync,
  base: Omit<RouterOptions, 'inbox' | 'marks' | 'newId' | 'fold'>,
): Routing => {
  const inbox = createInboxStore(db, () => new Date());
  const fold = createPushFold();
  // The router reads delivery's storm flush (§ 11) for § 6's "nothing due"; called only later.
  const stormDue = (manager: string): boolean => delivery.stormDue(manager);
  const marks = createRoutingMarks(db);
  const router = createRouter({ ...base, inbox, marks, stormDue, fold });
  const tree = () => treeIndex(base.sessions);
  const flush = digestFlush({ ...base, inbox, tree, now: Date.now });
  const pause = restartPause(db);
  const delivery = createDelivery({ ...base, inbox, db, flush, fold, pause });
  const restart = settleRestart({ ...base, inbox, pause, delivery });
  return { inbox, router, delivery, pause, restart };
};
