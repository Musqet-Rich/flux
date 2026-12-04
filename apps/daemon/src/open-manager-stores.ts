import type { DatabaseSync } from 'node:sqlite';

import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';
import type { SessionStore } from './create-session-store.ts';
import type { InboxStore } from './routing/create-inbox-store.ts';
import { createInboxStore } from './routing/create-inbox-store.ts';
import type { Router } from './routing/create-router.ts';
import { createRouter } from './routing/create-router.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20), how chain managers want their
// children reported (§ 6), and the chain managers' inboxes (§ 7) with the router that fills them
// (§ 5), connected to the daemon's event sink once that exists (create-daemon.ts).

export interface ManagerStores {
  held: HeldStore;
  reports: ReportStore;
  inbox: InboxStore;
  router: Router;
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
    router: createRouter({ ...base, inbox, reports }),
  };
};
