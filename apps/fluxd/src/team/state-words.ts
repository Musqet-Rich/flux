import type { SessionRow, WhyCode } from '@flux/protocol';

import { agentHistory } from '../session/agent-history.ts';

const reasons: ReadonlyMap<string, string> = new Map([
  ['question', 'it asks something'],
  ['failed', 'its last turn failed'],
  ['cut', 'its work was cut off'],
  ['away', 'its box was away, and the operator is asked whether it goes on'],
  ['held', 'its messages are held until somebody lets them go'],
  ['worktree_failed', 'its worktree could not be made'],
  ['context_full', 'its context is full'],
  ['sign_in', 'the operator has to say whether a sign-in may be used'],
  ['other_account', 'its box is signed in to another account'],
  ['no_answer', 'its box cannot tell which account it uses'],
  ['no_agent', 'its agent was not found on its box'],
  ['unusable_agent', 'its agent cannot be used on its box'],
  ['service', 'the service cannot be reached'],
] satisfies [WhyCode, string][]);

const runs = {
  working: 'working',
  waiting_for_account: 'waiting for an account',
  needs_you: 'needs somebody',
  finished: 'its turn is over',
};

const notBegun = 'not begun yet';

// A first turn that is still to come, or the first since the context was cleared, if there is work for it.
const isToBegin = ({ state, queued }: Pick<SessionRow, 'state' | 'queued'>): boolean =>
  state?.run === 'finished' &&
  (!state.turn || (queued > 0 && agentHistory.lastTurn(state) === undefined));

// How a session of a team stands, in words for its manager. A reason of a later version is left out.
export const stateWords = (row: Pick<SessionRow, 'state' | 'queued'>): string => {
  const { state } = row;
  if (!state || isToBegin(row)) return notBegun;
  const reason = state.run === 'working' ? undefined : reasons.get(state.why ?? '');
  return reason === undefined ? runs[state.run] : `${runs[state.run]}, as ${reason}`;
};
