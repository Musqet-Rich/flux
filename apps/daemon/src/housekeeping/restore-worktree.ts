import type { SessionRecord } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import type { HandlerContext } from '../handler-context.ts';
import { inside } from '../inside.ts';

// Coming back to an archived session whose worktree is gone (ADR 0063 slice 32): a plain archive
// of merged work removes it, so an unarchive, the operator's Reopen or a Lead's revive alike,
// re-creates it at the same path from the session's branch, kept on the box. With that branch
// gone too it starts again from `origin/<branch>`, fetched first; with neither it is refused
// rather than opened empty. A deleted session, or a worktree the daemon did not make, is never
// re-created.

type Ctx = Pick<HandlerContext, 'git' | 'worktreesDir'>;

const gone = (record: SessionRecord, why: string): DaemonError =>
  new DaemonError('not_found', `worktree ${record.worktree} is gone: ${why}`);

const ours = (ctx: Ctx, worktree: string): boolean => {
  try {
    inside(ctx.worktreesDir, worktree);
    return true;
  } catch {
    return false;
  }
};

const resolves = async (ctx: Ctx, repo: string, ref: string): Promise<boolean> => {
  try {
    await ctx.git.revParse(repo, ref);
    return true;
  } catch {
    return false;
  }
};

export const restoreWorktree = async (ctx: Ctx, record: SessionRecord): Promise<void> => {
  const { repo, worktree, branch } = record;
  if (record.deleted === true) throw gone(record, 'the session was deleted');
  if (!ours(ctx, worktree)) throw gone(record, 'flux did not make it, so it is not re-created');
  // One removed by hand still holds its branch in git's list until pruned.
  await ctx.git.pruneWorktrees(repo);
  if ((await ctx.git.branches(repo)).includes(branch)) {
    await ctx.git.addWorktree(repo, worktree, branch, null);
    return;
  }
  // A failed fetch is no refusal: the last fetched refs still serve.
  await ctx.git.fetchOrigin(repo, branch);
  const remote = `origin/${branch}`;
  if (!(await resolves(ctx, repo, `refs/remotes/${remote}`))) {
    throw gone(record, `branch ${branch} is on neither the box nor origin; open a new session`);
  }
  await ctx.git.addWorktree(repo, worktree, branch, remote);
};
