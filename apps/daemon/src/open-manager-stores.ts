import type { DatabaseSync } from 'node:sqlite';

import type { ReportStore } from './chain-floor/create-report-store.ts';
import { createReportStore } from './chain-floor/create-report-store.ts';
import type { HeldStore } from './create-held-store.ts';
import { createHeldStore } from './create-held-store.ts';

// The stores ADR 0042's manager work keeps in the one SQLite file, opened beside the others
// (open-stores.ts): the nudge sequences' held writes (§ 20) and how chain managers want their
// children reported (§ 6).

export interface ManagerStores {
  held: HeldStore;
  reports: ReportStore;
}

export const openManagerStores = (db: DatabaseSync): ManagerStores => ({
  held: createHeldStore(db),
  reports: createReportStore(db),
});
