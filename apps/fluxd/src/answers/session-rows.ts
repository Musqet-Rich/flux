import type { KnownEntry, RowStamps, SessionRow, SessionState } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { oneRow } from './one-row.ts';
import { questionIn } from './question-in.ts';
import { reportNow } from './report-now.ts';

type Log = Pick<
  LogStore,
  | 'values'
  | 'activity'
  | 'lastWords'
  | 'lastReport'
  | 'lastReports'
  | 'turns'
  | 'queueItem'
  | 'toOurs'
>;
type Of<K extends KnownEntry['kind']> = Extract<KnownEntry, { kind: K }>;

// What the operator did with a session. Each takes the place of what stood in the row.
const marked = (row: SessionRow, marks: readonly Of<'session.mark'>[]): SessionRow => {
  const stamps: RowStamps = { ...row.stamps };
  const next = { ...row };
  for (const { body, stamp } of marks) {
    stamps[body.name] = stamp;
    if (body.name === 'title') next.title = body.value ?? row.title;
    else if (body.name === 'place') next.place = body.value;
    else if (body.name === 'order') next.order = body.value;
    else next.seen = body.value;
  }
  return { ...next, stamps };
};

const bySession = <T extends KnownEntry>(entries: readonly T[]): Map<string | undefined, T[]> =>
  Map.groupBy(entries, ({ session }) => session);

// The program of an agent answers an order like `/cost` in words of its own. They are no question of the
// agent, so it goes by the last turn that a model answered in, if that is known.
const questionOf = (log: Log, session: string, { answered }: SessionState): string | undefined =>
  questionIn(log.lastWords(session, answered?.turn) ?? '');

// The lines of the session list as they are now (1-log, 3.3), worked out from what is in force: of
// one session, or of all. None for a session that is not here.
export const sessionRows = (log: Log, only?: string): SessionRow[] => {
  const owners = bySession(log.values('session.owner', only));
  const states = bySession(log.values('session.state', only));
  const deletions = bySession(log.values('session.deleted', only));
  const marks = bySession(log.values('session.mark', only));
  return log.values('session.created', only).flatMap(({ session, body, time }) => {
    if (session === undefined) return [];
    const [taken] = owners.get(session) ?? [];
    const [deletion] = deletions.get(session) ?? [];
    const { queued, active = time } = log.activity(session);
    const state = states.get(session)?.[0]?.body ?? null;
    const asks = state?.why === 'question' ? questionOf(log, session, state) : undefined;
    const report = typeof body.reportsTo === 'string' ? reportNow(log, session, state) : undefined;
    const row: SessionRow = {
      session,
      agent: body.agent,
      title: body.title,
      repo: body.repo,
      reportsTo: body.reportsTo,
      owner: taken?.body.box ?? ids.boxOf(session),
      term: taken?.term ?? 1,
      state,
      queued,
      active,
      deleted:
        deletion?.body.deleted === true
          ? Math.max(0, log.toOurs(ids.boxOf(deletion.log), deletion.time))
          : null,
      ...(asks !== undefined && { asks }),
      ...(report && {
        reportNeeds: report.needs,
        reportKind: report.kind,
        reportStatus: oneRow.cut(oneRow.flat(report.status)),
      }),
      stamps: deletion === undefined ? {} : { deleted: deletion.stamp },
    };
    return [marked(row, marks.get(session) ?? [])];
  });
};
