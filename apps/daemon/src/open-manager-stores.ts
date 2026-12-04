import type { DatabaseSync } from 'node:sqlite';

import type { Attention } from './attention/create-attention.ts';
import { createAttention } from './attention/create-attention.ts';
import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';
import type { SessionStore } from './create-session-store.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20), how chain managers want their
// children reported (§ 6), and the tree rows' attention data with the § 6 counters (§ 17),
// connected to the daemon's ephemeral sink once that exists (create-daemon.ts).

export interface ManagerStores {
  held: HeldStore;
  reports: ReportStore;
  attention: Attention;
}

export const openManagerStores = (
  db: DatabaseSync,
  base: { sessions: SessionStore },
): ManagerStores => ({
  held: createHeldStore(db),
  reports: createReportStore(db),
  attention: createAttention({ db, sessions: base.sessions }),
});
