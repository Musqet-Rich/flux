import type { SessionRow } from '@flux/protocol';

const reasons = new Set<unknown>([
  'sign_in',
  'other_account',
  'no_answer',
  'no_agent',
  'unusable_agent',
]);

// Whether a session needs what only the operator can put right: its account or its agent. Until then it
// gets nothing, whatever is sent to it.
export const isForOperator = ({ state }: Pick<SessionRow, 'state'>): boolean =>
  state?.run === 'needs_you' && reasons.has(state.why);
