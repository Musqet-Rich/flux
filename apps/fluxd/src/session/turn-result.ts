import type { SessionState, TurnHow } from '@flux/protocol';

import type { TurnEnd } from '../agent/agent.ts';

export interface TurnResult {
  readonly how: TurnHow;
  // A code, for `turn.ended`.
  readonly reason: string | null;
  // What the agent said about it, for the person.
  readonly text?: string;
  readonly run: SessionState['run'];
  readonly why: string | null;
  // What stopped it, for the agent that is to carry on once that is over (5-accounts, 3.3 and 3.4).
  readonly stopped?: string;
}

const stoppedBy = {
  service: 'The service could not be reached',
  limit: 'The account that paid was used up',
  billing: 'The account that paid was refused',
  'signed-out': 'The account that paid was signed out',
};

// Nobody manages these sessions, so there is no report to say it (4-session-life, 2.2).
const isQuestion = (text: string): boolean => /[?？]["'”’)\]*_`]*$/u.test(text.trimEnd());

// What the end of a turn means for the session (4-session-life, 2.1 and 2.2). `last`: the last
// piece of text the agent wrote in it.
export const turnResult = (end: TurnEnd, last: string): TurnResult => {
  if (!('why' in end)) {
    return end.how === 'finished' && isQuestion(last)
      ? { how: 'finished', reason: null, run: 'needs_you', why: 'question' }
      : { how: end.how, reason: null, run: 'finished', why: null };
  }
  const said = { how: end.how, reason: end.why, text: end.reason };
  if (end.how === 'failed') return { ...said, run: 'needs_you', why: 'failed' };
  const why = end.why === 'service' ? 'service' : 'no_account';
  const stopped = `${stoppedBy[end.why]}, so your last turn stopped before its end.`;
  return { ...said, run: 'waiting_for_account', why, stopped };
};
