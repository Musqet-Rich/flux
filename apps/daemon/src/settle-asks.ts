import type { EventLog } from './create-event-log.ts';
import { openAsks } from './open-asks.ts';

// Every `ask` of one session still open in its log (no `ask.answered` for its id) is answered
// `aborted`; returns how many were. Used on start (settle-orphans.ts, ADR 0017): flux_ask was
// removed in 2.0, so an ask an older daemon left open has nobody to answer it.

export const settleAsks = (log: EventLog, session: string): number => {
  const open = openAsks(log, session);
  for (const askId of open) {
    log.append(session, { type: 'ask.answered', payload: { askId, answer: '', by: 'aborted' } });
  }
  return open.length;
};
