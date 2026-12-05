import type { DatabaseSync } from 'node:sqlite';

import type { Attention } from './attention/create-attention.ts';
import { createAttention } from './attention/create-attention.ts';
import type { AutoCompact } from './auto-compact/create-auto-compact.ts';
import { createAutoCompact } from './auto-compact/create-auto-compact.ts';
import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore } from './create-held-store.ts';
import type { Delivery } from './delivery/create-delivery.ts';
import { createDelivery } from './delivery/create-delivery.ts';
import { createHeldStore } from './create-held-store.ts';
import type { SessionStore } from './create-session-store.ts';
import type { InboxStore } from './routing/create-inbox-store.ts';
import { createInboxStore } from './routing/create-inbox-store.ts';
import type { Router } from './routing/create-router.ts';
import { createRouter } from './routing/create-router.ts';
import { createRoutingMarks } from './routing/create-routing-marks.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20), how chain managers want their
// children reported (§ 6), and the chain managers' inboxes (§ 7) with the router that fills them
// (§ 5) and the delivery that empties them into wakes (§§ 7–8), and the tree rows' attention data with the § 6 counters (§ 17), each connected to the
// daemon's sinks once they exist (create-daemon.ts).

export interface ManagerStores {
  held: HeldStore;
  reports: ReportStore;
  inbox: InboxStore;
  router: Router;
  delivery: Delivery;
  attention: Attention;
  // The chain managers' auto-compact (§ 12), opened with the settings it reads the red line from.
  openAuto: (settings: Parameters<typeof createAutoCompact>[0]['settings']) => AutoCompact;
}

export const openManagerStores = (
  db: DatabaseSync,
  base: { log: EventLog; sessions: SessionStore },
): ManagerStores => {
  const reports = createReportStore(db);
  const inbox = createInboxStore(db, () => new Date());
  return {
    held: createHeldStore(db),
    reports,
    inbox,
    router: createRouter({ ...base, inbox, reports, marks: createRoutingMarks(db) }),
    delivery: createDelivery({ ...base, inbox }),
    attention: createAttention({ db, sessions: base.sessions }),
    openAuto: (settings) => createAutoCompact({ db, sessions: base.sessions, settings }),
  };
};
