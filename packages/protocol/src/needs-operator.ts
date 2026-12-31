import type { SessionRow } from './session-row.ts';

// What no manager can mend: it is about who pays, or about what is on the box itself.
const onlyTheirs: ReadonlySet<string> = new Set([
  'sign_in',
  'other_account',
  'no_answer',
  'no_agent',
  'unusable_agent',
]);

// Whether a session in Needs you needs the operator, and not its manager. Without one, everything
// does (6-director, 2).
export const needsOperator = (
  { state, reportNeeds }: Pick<SessionRow, 'state' | 'reportNeeds'>,
  hasManager: boolean,
): boolean =>
  state?.run === 'needs_you' &&
  (!hasManager || reportNeeds === 'operator' || onlyTheirs.has(state.why ?? ''));
