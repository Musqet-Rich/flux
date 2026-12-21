import type { DatabaseSync } from 'node:sqlite';

import type { ReportStore } from '../src/chain-floor/create-report-store.ts';
import { createReportStore } from '../src/chain-floor/create-report-store.ts';
import type { InboxStore } from '../src/routing/create-inbox-store.ts';
import type { DigestFlush } from '../src/routing/digest-flush.ts';
import { digestFlush } from '../src/routing/digest-flush.ts';

export interface FlushRig {
  reports: ReportStore;
  flush: DigestFlush;
}

// § 6's digest flush (routing/digest-flush.ts) over a test's real stores, as open-routing.ts wires
// it for the daemon, with the report store beside it.
export const flushRig = (db: DatabaseSync, inbox: InboxStore, now: () => number): FlushRig => {
  const reports = createReportStore(db);
  const flush = digestFlush({ inbox, now });
  return { reports, flush };
};
