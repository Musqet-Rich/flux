import type { SessionLog } from './session-log.ts';

// Whether a worktree is to be made now for a session that has none (4-session-life, 3.1 and 3.5).
// `again`: somebody asked for it, so one that failed is tried once more. One that the agent asked for
// waits while the person has the word: after a Stop, a question or a turn that failed, until a
// message goes next.
export const isWorktreeDue = (log: SessionLog, again: boolean): boolean => {
  if (!log.needsWorktree()) return false;
  const { doing, afterTurn, turn, why } = log.state() ?? {};
  if (doing === 'worktree') return true;
  if (doing !== 'none') return false;
  if (!afterTurn?.worktree) return again;
  if (why === 'worktree_failed' && !again) return false;
  return (turn?.how === 'finished' && why !== 'question') || log.waiting().length > 0;
};
