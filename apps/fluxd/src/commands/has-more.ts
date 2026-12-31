import { leftOpen } from '../session/left-open.ts';
import type { SessionLog } from '../session/session-log.ts';
import { worktreeDue } from '../session/worktree-due.ts';

// Whether anything is left to do in a session that no agent runs. If it is another box's, its runner
// leaves it alone.
export const hasMore = (log: SessionLog): boolean => {
  const { background, doing, afterTurn } = log.state() ?? {};
  if (log.queue().length > 0 || background || doing === 'compact' || afterTurn?.compact)
    return true;
  if (worktreeDue.isDue(log, false)) return true;
  const { turn, given } = leftOpen(log);
  return turn !== undefined || given.length > 0;
};
