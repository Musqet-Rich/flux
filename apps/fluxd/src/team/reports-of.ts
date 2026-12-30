import type { KnownEntry } from '@flux/protocol';
import { stamps } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

export type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;

// The reports of a session that count, whoever had them already, the oldest first.
export const reportsOf = (log: Pick<LogStore, 'values'>, session: string): ReportEntry[] =>
  log.values('report', session).toSorted(stamps.inSession);
