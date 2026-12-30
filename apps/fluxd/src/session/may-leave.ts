import type { Leaving } from '../repos/leave-worktree.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { SessionParts } from './session-parts.ts';
import { whyWorktreeStays } from './why-worktree-stays.ts';

// Whether the folder that the log gives a session may go, by what is in it. `isMergedOnly`: only if
// a merged pull request of the session ends with its last commit. Never rejects.
export const mayLeave = async (
  log: SessionLog,
  repos: Pick<SessionParts['repos'], 'leaving'>,
  isMergedOnly = false,
): Promise<Leaving> => {
  const had = whyWorktreeStays.had(log);
  if (!had) return { why: whyWorktreeStays.hasNone };
  try {
    return await repos.leaving({
      session: sessionNames.forAgent(log.session),
      folder: had.folder,
      merged: whyWorktreeStays.merged(log),
      ...(isMergedOnly && { isMergedOnly }),
    });
  } catch (error) {
    return { why: whyNoWorktree(error) };
  }
};
