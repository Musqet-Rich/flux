import { sep } from 'node:path';

import { team } from '../team/team.ts';
import type { SessionLog } from './session-log.ts';
import { sessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';

export interface WorktreeHad {
  readonly folder: string;
  readonly branch: string;
}

// The worktree that the log gives a session, if it has one. A branch is named only with it.
const had = (log: SessionLog): WorktreeHad | undefined => {
  const { folder, branch } = log.state() ?? {};
  return typeof folder === 'string' && typeof branch === 'string' ? { folder, branch } : undefined;
};

type Known = Pick<SessionParts, 'box' | 'log' | 'now'>;

// Whether another session of this box was opened in this folder, or in one in it. It would have no
// folder any more. One that was deleted counts for as long as it can be brought back.
const isShared = (parts: Known, its: string, folder: string): boolean =>
  parts.log.values('session.state').some(({ session, body: { folder: at } }) => {
    if (session === undefined || session === its || typeof at !== 'string') return false;
    if (at !== folder && !at.startsWith(folder + sep)) return false;
    return sessionLog(parts, session).isOurs() && !parts.log.toErase().includes(session);
  });

interface Wanted {
  readonly isErased?: boolean;
  // Because it is settled by hand, and only for as long as it is.
  readonly isSettled?: boolean;
}

const isBack = ({ log }: Known, session: string): boolean => {
  const row = team.row(log, session);
  return row !== undefined && team.isOpen(row);
};

const hasNone = 'The session has no worktree.';

// What of the sessions keeps its worktree from going, as a sentence for the person. The queue of
// one that is erased waits for nobody.
const why = (
  parts: Known & Pick<SessionParts, 'hasCommand'>,
  log: SessionLog,
  { isErased = false, isSettled = false }: Wanted = {},
): string | undefined => {
  const { run, doing = 'none', background, afterTurn } = log.state() ?? {};
  const its = had(log);
  if (!its) return hasNone;
  if (isSettled && isBack(parts, log.session)) return 'The session was brought back.';
  if (doing !== 'none' || run === 'working') return 'The agent is at work.';
  if ((background ?? []).length > 0) return 'Something that the agent started still runs.';
  if (afterTurn?.worktree || afterTurn?.move)
    return 'The session is about to go to another folder.';
  if (!isErased && log.queue().length > 0) return 'A message waits for the agent.';
  if (parts.hasCommand(its.folder)) return 'A command in the terminal still runs in it.';
  return isShared(parts, log.session, its.folder)
    ? 'Another session works in it, or did and can still be brought back.'
    : undefined;
};

// The last commits of its pull requests that were merged.
const merged = (log: SessionLog): string[] =>
  (log.state()?.pullRequests ?? []).flatMap(({ state, head }) =>
    state === 'merged' && typeof head === 'string' ? [head] : [],
  );

// All that the log says of whether the worktree of a session may go (4-session-life, 2.3).
export const whyWorktreeStays = { had, hasNone, why, merged };
