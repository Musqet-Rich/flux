import type { EventLog } from './create-event-log.ts';
import { openAsks } from './open-asks.ts';

// Every `ask` of one session still open in its log (no `ask.answered` for its id) is answered
// `aborted`; returns how many were. Used on start for the sessions the last daemon left
// waiting (settle-orphans.ts, ADR 0017) and when an agent is closed on purpose (session-
// lifecycle.ts, ADR 0018). With `abort`, an ask the registry still holds is settled there and
// its control handler logs the answer; only an ask nobody is waiting on is logged here.

export const settleAsks = (
  log: EventLog,
  session: string,
  abort: (askId: string) => boolean = () => false,
): number => {
  const open = openAsks(log, session);
  for (const askId of open) {
    if (abort(askId)) continue;
    log.append(session, { type: 'ask.answered', payload: { askId, answer: '', by: 'aborted' } });
  }
  return open.length;
};
