import type { DatabaseSync } from 'node:sqlite';

import type { Accounts } from './account/open-accounts.ts';
import { openAccounts } from './account/open-accounts.ts';
import type { Attention } from './attention/create-attention.ts';
import { createAttention } from './attention/create-attention.ts';
import type { AutoCompact } from './auto-compact/create-auto-compact.ts';
import { createAutoCompact } from './auto-compact/create-auto-compact.ts';
import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';
import type { CompactQueue } from './manager/create-compact-queue.ts';
import { createCompactQueue } from './manager/create-compact-queue.ts';
import { createSessionWaits } from './manager/create-session-waits.ts';
import type { PrWakeStore } from './pr-wake-store.ts';
import { prWakeStore } from './pr-wake-store.ts';
import type { Routing } from './routing/open-routing.ts';
import { openRouting } from './routing/open-routing.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20), how chain managers want their
// children reported (§ 6), and the chain managers' inboxes (§ 7) with the router that fills them
// (§ 5) and the delivery that empties them into wakes (§§ 7–8, routing/open-routing.ts), and the tree
// rows' attention data with the § 6 counters (§ 17), each connected to the daemon's sinks once
// they exist (create-daemon.ts). The sessions' background PR waits (ADR 0058) are kept here too:
// the router reads a pending one as the session waiting on a PR (§ 5).

export interface ManagerStores extends Routing {
  held: HeldStore;
  reports: ReportStore;
  attention: Attention;
  // The chain managers' auto-compact (§ 12), opened with the settings it reads the red line from.
  openAuto: (settings: Parameters<typeof createAutoCompact>[0]['settings']) => AutoCompact;
  // Each session's Claude account and its usage windows, shown with every summary.
  accountUsage: Accounts['accountUsage'];
  // What the Spend page reads (ADR 0063 § 11), only by `spend.read` and `spend.setStopLine`.
  spend: Accounts['spend'];
  // Each session's last report (ADR 0046 § 2), kept by the attention tracker, read by the list.
  lastReports: Attention['lastReports'];
  // The session waits (`flux send --wait`, manager/wait-target.ts), woken from the event fan-out.
  waits: ReturnType<typeof createSessionWaits>;
  // The managers' `/compact`s kept for busy sessions (ADR 0056), woken by the waits.
  compacts: CompactQueue;
  // The sessions' pending background PR waits (ADR 0058), run by create-pr-wakes.ts.
  prWakeStore: PrWakeStore;
}

export const openManagerStores = (
  db: DatabaseSync,
  // What the router reads (routing/open-routing.ts), typed from it to keep this file's imports few.
  base: Pick<Parameters<typeof openRouting>[1], 'log' | 'sessions' | 'settings'>,
): ManagerStores => {
  const reports = createReportStore(db);
  const attention = createAttention({ db, sessions: base.sessions });
  const waits = createSessionWaits();
  const wakes = prWakeStore(db);
  const waiting = (session: string): boolean => wakes.of(session).length > 0;
  return {
    held: createHeldStore(db),
    reports,
    ...openRouting(db, { ...base, reports, waiting }),
    attention,
    lastReports: attention.lastReports,
    openAuto: (settings) => createAutoCompact({ db, sessions: base.sessions, settings }),
    ...openAccounts(db),
    waits,
    compacts: createCompactQueue({ waits }),
    prWakeStore: wakes,
  };
};
