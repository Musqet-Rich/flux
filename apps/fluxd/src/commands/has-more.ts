import type { IsLeft } from '../session/left-once.ts';
import { isLeftOpen } from '../session/is-left-open.ts';
import type { SessionLog } from '../session/session-log.ts';
import { worktreeDue } from '../session/worktree-due.ts';

// Whether anything is left to do in a session that no agent runs. If it is another box's, its runner
// leaves it alone.
export const hasMore = (log: SessionLog, isLeft: IsLeft = isLeftOpen): boolean => {
  const { background, doing, afterTurn } = log.state() ?? {};
  if (log.queue().length > 0 || background || doing === 'compact' || afterTurn?.compact)
    return true;
  return worktreeDue.isDue(log, false) || isLeft(log);
};
