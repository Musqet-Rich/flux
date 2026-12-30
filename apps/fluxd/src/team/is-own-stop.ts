import type { KnownEntry } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { stopperOf } from './stopper-of.ts';
import { stoppedBy } from './stopped-by.ts';

type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;

// Whether a report tells of a Stop that the operator or this manager made. The Director's Stop of a
// Builder is news to its Lead.
export const isOwnStop = (log: LogStore, manager: string, one: ReportEntry): boolean => {
  const { session = '', body } = one;
  if (body.code !== 'stopped') return false;
  const stopper =
    typeof body.turn === 'string' ? stopperOf(log, session, body.turn) : stoppedBy(log, session);
  return stopper === 'operator' || stopper === manager;
};
