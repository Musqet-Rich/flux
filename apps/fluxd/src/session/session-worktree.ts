import { NoBranchError } from '../repos/no-branch-error.ts';
import type { WorktreeMade } from '../repos/open-repos.ts';
import { RepoError } from '../repos/repo-error.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import { leftovers } from './leftovers.ts';
import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { SessionParts } from './session-parts.ts';

// Or why there is none, as a sentence for the person.
export type WorktreeOutcome = { readonly made: WorktreeMade } | { readonly why: string };

const make = async (parts: SessionParts, log: SessionLog): Promise<WorktreeMade> => {
  const { session } = log;
  // Something that was started for it could still write in the folder that is made anew.
  await parts.endLeftovers(session);
  const state = log.state();
  const { repo, branch } = state?.afterTurn?.worktree ?? state ?? {};
  if (!repo) throw new RepoError('It is not known any more which repo it is to work in.');
  const wanted = {
    session: sessionNames.forAgent(session),
    term: log.term(),
    repo,
    mark: leftovers.environment(session),
  };
  try {
    return await parts.repos.worktree({ ...wanted, branch: branch ?? undefined });
  } catch (error) {
    // After a merge the branch is often deleted at the remote. Its work is in the default one then.
    const hadOne = (state?.turn ?? null) !== null && !state?.afterTurn?.worktree;
    if (!hadOne || !(error instanceof NoBranchError)) throw error;
    const made = await parts.repos.worktree({ ...wanted, branch: undefined });
    return { ...made, text: `${error.message} ${made.text}` };
  }
};

// Makes the worktree that the log says a session is to have, or have again. No agent of it may run.
// Never rejects.
export const sessionWorktree = async (
  parts: SessionParts,
  log: SessionLog,
): Promise<WorktreeOutcome> => {
  try {
    return { made: await make(parts, log) };
  } catch (error) {
    return { why: whyNoWorktree(error) };
  }
};
