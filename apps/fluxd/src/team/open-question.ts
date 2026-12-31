import { fluxItem, stamps } from '@flux/protocol';

import { firstOf } from '../first-of.ts';
import type { LogStore } from '../log/log-store.ts';
import { reportWeight } from './report-weight.ts';
import type { ReportEntry } from './reports-of.ts';

// The last question of a session to its manager, if nobody has written to it since.
export const openQuestion = (
  log: Pick<LogStore, 'newest'>,
  session: string,
): ReportEntry | undefined => {
  const order = firstOf(
    log.newest('queue', session),
    ({ body }) => fluxItem.isWritten(body) && body.status === 'given' && body.onlyToKnow !== true,
  );
  for (const report of log.newest('report', session)) {
    if (order && stamps.inSession(report, order) < 0) return undefined;
    if (reportWeight.isQuestion(report.body)) return report;
  }
  return undefined;
};
