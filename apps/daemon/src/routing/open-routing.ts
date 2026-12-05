import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import type { Delivery } from '../delivery/create-delivery.ts';
import { createDelivery } from '../delivery/create-delivery.ts';
import type { RestartPause } from '../delivery/restart-pause.ts';
import { restartPause } from '../delivery/restart-pause.ts';
import { settleRestart } from '../delivery/settle-restart.ts';
import type { InboxStore } from './create-inbox-store.ts';
import { createInboxStore } from './create-inbox-store.ts';
import type { Router, RouterOptions } from './create-router.ts';
import { createRouter } from './create-router.ts';
import { createRoutingMarks } from './create-routing-marks.ts';
import { digestFlush } from './digest-flush.ts';
import { treeIndex } from '../tree/tree-index.ts';

// The routing core's stores (ADR 0042 §§ 5, 7, 19), opened together for open-manager-stores.ts:
// the chain managers' inboxes, the router's marks, the router that fills the inboxes, and the
// delivery that empties them into wakes (§§ 7–8), flushing digests as they come due (§ 6), and a
// start's routing work with the deliveries pause it may set (§ 12).

export interface Routing {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
  // § 12's deliveries pause, which § 10's stuck clocks also wait on (`paused`).
  pause: RestartPause;
  restart: ReturnType<typeof settleRestart>;
}

export const openRouting = (
  db: DatabaseSync,
  base: Omit<RouterOptions, 'inbox' | 'marks' | 'newId'>,
): Routing => {
  const inbox = createInboxStore(db, () => new Date());
  // The router reads delivery's storm flush (§ 11) for § 6's "nothing due"; called only later.
  const stormDue = (manager: string): boolean => delivery.stormDue(manager);
  const router = createRouter({ ...base, inbox, marks: createRoutingMarks(db), stormDue });
  const tree = () => treeIndex(base.sessions);
  const flush = digestFlush({ ...base, inbox, tree, now: Date.now });
  const pause = restartPause(db);
  const delivery = createDelivery({ ...base, inbox, db, flush, pause });
  const restart = settleRestart({
    ...base,
    inbox,
    pause,
    delivery,
    newId: () => randomBytes(4).toString('hex'),
  });
  return { inbox, router, delivery, pause, restart };
};
