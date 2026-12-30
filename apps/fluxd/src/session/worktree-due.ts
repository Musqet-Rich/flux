import type { SessionLog } from './session-log.ts';

// Whether a worktree is to be made now for a session that has none (4-session-life, 3.1 and 3.5).
// `again`: somebody asked for it, so one that failed is tried once more. One that the agent asked for
// waits while the person has the word: after a Stop, a question or a turn that failed, until a
// message goes next.
const isDue = (log: SessionLog, again: boolean): boolean => {
  if (!log.needsWorktree()) return false;
  const { doing, afterTurn, turn, why } = log.state() ?? {};
  // The person is asked first, as its box was away.
  if (why === 'away' && log.waiting().length === 0) return false;
  if (doing === 'worktree') return true;
  if (doing !== 'none') return false;
  if (!afterTurn?.worktree) return again;
  if (why === 'worktree_failed' && !again) return false;
  return (turn?.how === 'finished' && why !== 'question') || log.waiting().length > 0;
};

// Whether an agent that still holds a message has to go to another folder before it reads that.
// However its last turn ended: it would not wait for the person. Only a Stop takes the message from it.
const isAwaited = (log: SessionLog): boolean => {
  const { doing, turn } = log.state() ?? {};
  const mayRead = turn?.how !== 'stopped' || log.waiting().length > 0;
  return log.needsWorktree() && doing === 'none' && mayRead && log.isOurs();
};

export const worktreeDue = { isDue, isAwaited };
