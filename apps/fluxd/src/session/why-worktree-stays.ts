import type { SessionLog } from './session-log.ts';

export interface WorktreeHad {
  readonly folder: string;
  readonly branch: string;
}

// The worktree that the log gives a session, if it has one. A branch is named only with it.
const had = (log: SessionLog): WorktreeHad | undefined => {
  const { folder, branch } = log.state() ?? {};
  return typeof folder === 'string' && typeof branch === 'string' ? { folder, branch } : undefined;
};

const hasNone = 'The session has no worktree.';

// What of the session itself keeps its worktree from going, as a sentence for the person. The queue of
// one that is erased waits for nobody.
const why = (log: SessionLog, isErased = false): string | undefined => {
  const { run, doing = 'none', background, afterTurn } = log.state() ?? {};
  if (!had(log)) return hasNone;
  if (doing !== 'none' || run === 'working') return 'The agent is at work.';
  if ((background ?? []).length > 0) return 'Something that the agent started still runs.';
  if (afterTurn?.worktree || afterTurn?.move)
    return 'The session is about to go to another folder.';
  return !isErased && log.queue().length > 0 ? 'A message waits for the agent.' : undefined;
};

// The last commits of its pull requests that were merged.
const merged = (log: SessionLog): string[] =>
  (log.state()?.pullRequests ?? []).flatMap(({ state, head }) =>
    state === 'merged' && typeof head === 'string' ? [head] : [],
  );

// All that the log says of whether the worktree of a session may go (4-session-life, 2.3).
export const whyWorktreeStays = { had, hasNone, why, merged };
