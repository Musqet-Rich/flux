import type { SessionRow } from '@flux/protocol';
import { fluxItem, stamps } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { firstOf } from '../first-of.ts';
import { calledTo } from './called-to.ts';
import { reportWeight } from './report-weight.ts';
import { type Resting, restSince } from './rest-since.ts';
import { team } from './team.ts';
import { timeOf } from './time-of.ts';
import type { RestingMember } from './wake-facts.ts';
import { stoppedBy } from './stopped-by.ts';

const standsOf = (log: LogStore, row: SessionRow): Resting => {
  const { session, state, active } = row;
  const changes = log.values('session.state', session).map((one) => timeOf(log, one));
  return {
    state: state ?? undefined,
    // One that is only to be known counts nowhere as something that waits (6-director, 3.2).
    queued: log.queue(session).filter(({ body }) => body.onlyToKnow !== true).length,
    changed: Math.max(active, ...changes),
    members:
      team.roleOf(log, row) === 'lead'
        ? team.openUnder(log, session).map((one) => standsOf(log, one))
        : [],
  };
};

// Its last question, if nobody has written to it since.
const openQuestion = (log: LogStore, session: string): string | undefined => {
  const order = firstOf(
    log.newest('queue', session),
    ({ body }) => fluxItem.isWritten(body) && body.status === 'given' && body.onlyToKnow !== true,
  );
  for (const report of log.newest('report', session)) {
    if (order && stamps.inSession(report, order) < 0) return undefined;
    if (reportWeight.isQuestion(report.body)) return report.body.id;
  }
  return undefined;
};

// The open members of a manager that are at rest, and that it should hear of: of one it was not given a
// report, or the question of another has no answer yet (6-director, 3.3). `waiting`: the sessions whose
// reports wait.
export const memberRests = (
  log: LogStore,
  manager: SessionRow,
  waiting: ReadonlySet<string>,
): RestingMember[] => {
  const name = team.roleOf(log, manager) === 'director' ? 'director' : manager.session;
  return team.openUnder(log, name).flatMap((row) => {
    const { session } = row;
    const asks = openQuestion(log, session);
    if (asks === undefined && !waiting.has(session)) return [];
    // Asked last, as the team of a Lead is looked for among all sessions that ever were.
    const since = restSince(standsOf(log, row));
    if (since === undefined || stoppedBy(log, session) === 'operator') return [];
    return [{ of: calledTo(log, row), since, asks }];
  });
};
