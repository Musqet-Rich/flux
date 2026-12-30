import type { KnownEntry, SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { calledTo } from './called-to.ts';
import { isOwnStop } from './is-own-stop.ts';
import { operatorWrote } from './operator-wrote.ts';
import { reportWeight } from './report-weight.ts';
import { timeOf } from './time-of.ts';
import type { WaitingReport } from './wake-facts.ts';
import { stoppedBy } from './stopped-by.ts';

type ReportEntry = Extract<KnownEntry, { kind: 'report' }>;

// Those of the reports of one session that wait, the oldest first, with what Flux adds to them
// (6-director, 3.3).
export const withWords = (
  log: LogStore,
  manager: string,
  row: SessionRow,
  all: readonly ReportEntry[],
): WaitingReport[] => {
  const { session } = row;
  const from = calledTo(log, row);
  const isStopped = stoppedBy(log, session) === 'operator';
  return all.map((one) => ({
    body: one.body,
    from,
    at: timeOf(log, one),
    wakes: reportWeight.wakes(one.body) && !isStopped && !isOwnStop(log, manager, one),
    saysStopped: () => isStopped && one.body.code !== 'stopped' && one === all.at(-1),
    saysWrote: () => operatorWrote(log, session, one),
  }));
};
