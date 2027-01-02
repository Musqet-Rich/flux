import type { Report, SessionState } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { onlyWarned } from '../session/only-warned.ts';
import { turnsBefore } from '../session/turns-before.ts';

type Log = Pick<LogStore, 'lastReport' | 'lastReports' | 'turns' | 'queueItem'>;

// So many turns are looked back over, as a row is worked out anew with each change of its session.
const most = 20;

// What a session that needs somebody reported last. One on an earlier turn says nothing of now, unless
// only such came after it as do no work of the session: one that compacted, an order that the program
// answered by itself, or one for the warning of an update.
export const reportNow = (
  log: Log,
  session: string,
  state: SessionState | null,
): Report | undefined => {
  if (state?.run !== 'needs_you') return undefined;
  const last = log.lastReport(session);
  const now = state.turn?.id;
  const isOfNow = typeof last?.turn !== 'string' || last.turn === now;
  if (last === undefined || (isOfNow && last.code !== 'compacted')) return last;
  const turns = log.turns(session, most).map(({ body }) => body);
  const reports = log.lastReports(session, most);
  // The turn that the state names may not be over yet. One that only tries the service again says nothing of
  // now. Any other in which the session still needs somebody is for a warning.
  const isTrying = state.turn?.how === null && state.why === 'service';
  const isOver = turns.at(-1)?.turn === now;
  if (isTrying || (!isOver && state.turn?.how !== null)) return undefined;
  const ofWork = turns.filter(
    ({ turn, read }) =>
      read.length === 0 ||
      reports.some((one) => one.turn === turn) ||
      !onlyWarned(log, session, read),
  );
  return turnsBefore.reported(ofWork.toReversed(), reports);
};
