import type { Report, SessionState } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { turnsBefore } from '../session/turns-before.ts';

type Log = Pick<LogStore, 'lastReport' | 'lastReports' | 'turns'>;

// So many turns are looked back over, as a row is worked out anew with each change of its session.
const most = 20;

// What a session that needs somebody reported last. One on an earlier turn says nothing of now, unless
// only such came after it as do no work of the session: one that compacted, or an order that the program
// answered by itself.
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
  // The turn that the state names may not be over yet.
  if (turns.at(-1)?.turn !== now) return undefined;
  return turnsBefore.reported(turns.toReversed(), log.lastReports(session, most));
};
