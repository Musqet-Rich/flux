import type { SessionState } from '@flux/protocol';

type AfterTurn = NonNullable<SessionState['afterTurn']>;

// What waits for the turn to end, once this of it is another. The rest stays, as the whole of it is one
// field of the state.
export const afterTurn = (
  state: Pick<SessionState, 'afterTurn'> | undefined,
  change: AfterTurn,
): AfterTurn | null => {
  const { move = null, worktree = null, compact = null } = { ...state?.afterTurn, ...change };
  if (move === null && worktree === null && compact === null) return null;
  return { move, worktree, ...(compact !== null && { compact }) };
};
