import type { DatabaseSync } from 'node:sqlite';

import type { ReportStore } from './chain-floor/create-report-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { SessionStore } from './create-session-store.ts';
import type { Delivery } from './delivery/create-delivery.ts';
import { createDelivery } from './delivery/create-delivery.ts';
import type { InboxStore } from './routing/create-inbox-store.ts';
import { createInboxStore } from './routing/create-inbox-store.ts';
import type { Router } from './routing/create-router.ts';
import { createRouter } from './routing/create-router.ts';
import { createRoutingMarks } from './routing/create-routing-marks.ts';

// The chain managers' inboxes (ADR 0042 § 7), the router that fills them (§ 5) with its marks
// (§ 19), and the delivery that empties them into wakes (§§ 7–8), opened over one database for
// the manager stores (open-manager-stores.ts).

export interface RoutingStores {
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
}

export const openRouting = (
  db: DatabaseSync,
  base: { log: EventLog; sessions: SessionStore; reports: ReportStore },
): RoutingStores => {
  const inbox = createInboxStore(db, () => new Date());
  const { reports } = base;
  return {
    inbox,
    router: createRouter({ ...base, inbox, reports, marks: createRoutingMarks(db) }),
    delivery: createDelivery({ ...base, inbox }),
  };
};
