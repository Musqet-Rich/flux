import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { memberRests } from './member-rests.ts';
import { oldReports } from './old-reports.ts';
import type { RestingMember } from './wake-facts.ts';

// Those at rest that it is to hear of. Not of a question that only the Director before it was given: that
// comes with the handover, and the choice of a Director is no wake by itself (6-director, 3.1).
export const restsToTell = (
  log: LogStore,
  row: SessionRow,
  waiting: ReadonlySet<string>,
): readonly RestingMember[] => {
  const all = memberRests(log, row, waiting);
  if (all.length === 0) return all;
  const old = oldReports(log, row.session);
  return all.filter(({ of, asks }) => waiting.has(of.id) || asks === undefined || !old.has(asks));
};
