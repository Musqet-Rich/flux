import type { DatabaseSync } from 'node:sqlite';

import type { AccountUsage } from './account/create-account-usage.ts';
import { createAccountUsage } from './account/create-account-usage.ts';
import type { Attention } from './attention/create-attention.ts';
import { createAttention } from './attention/create-attention.ts';
import type { AutoCompact } from './auto-compact/create-auto-compact.ts';
import { createAutoCompact } from './auto-compact/create-auto-compact.ts';
import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { EventLog } from './create-event-log.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';
import type { SessionStore } from './create-session-store.ts';
import type { SettingsStore } from './create-settings-store.ts';
import type { Routing } from './routing/open-routing.ts';
import { openRouting } from './routing/open-routing.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20), how chain managers want their
// children reported (§ 6), and the chain managers' inboxes (§ 7) with the router that fills them
// (§ 5) and the delivery that empties them into wakes (§§ 7–8, routing/open-routing.ts), and the tree
// rows' attention data with the § 6 counters (§ 17), each connected to the daemon's sinks once
// they exist (create-daemon.ts).

export interface ManagerStores extends Routing {
  held: HeldStore;
  reports: ReportStore;
  attention: Attention;
  // The chain managers' auto-compact (§ 12), opened with the settings it reads the red line from.
  openAuto: (settings: Parameters<typeof createAutoCompact>[0]['settings']) => AutoCompact;
  // Each session's Claude account and its usage windows, shown with every summary.
  accountUsage: AccountUsage;
  // Each session's last report (ADR 0046 § 2), kept by the attention tracker, read by the list.
  lastReports: Attention['lastReports'];
}

export const openManagerStores = (
  db: DatabaseSync,
  base: { log: EventLog; sessions: SessionStore; settings: SettingsStore },
): ManagerStores => {
  const reports = createReportStore(db);
  const attention = createAttention({ db, sessions: base.sessions });
  return {
    held: createHeldStore(db),
    reports,
    ...openRouting(db, { ...base, reports }),
    attention,
    lastReports: attention.lastReports,
    openAuto: (settings) => createAutoCompact({ db, sessions: base.sessions, settings }),
    accountUsage: createAccountUsage(db),
  };
};
