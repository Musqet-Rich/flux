import { RepoError } from '../repos/repo-error.ts';
import type { WorktreeMade } from '../repos/open-repos.ts';
import { leftovers } from './leftovers.ts';
import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { SessionParts } from './session-parts.ts';

// Makes the worktree that the log says a session is to have. No agent of it may run.
export const sessionWorktree = async (
  parts: SessionParts,
  log: SessionLog,
): Promise<WorktreeMade> => {
  const { session } = log;
  // Something that was started for it could still write in the folder that is made anew.
  await parts.endLeftovers(session);
  const state = log.state();
  const { repo, branch } = state?.afterTurn?.worktree ?? state ?? {};
  if (!repo) throw new RepoError('It is not known any more which repo it is to work in.');
  return parts.repos.worktree({
    session: sessionNames.forAgent(session),
    term: log.term(),
    repo,
    branch: branch ?? undefined,
    mark: leftovers.environment(session),
  });
};
