import type { Runner } from './git-actions.ts';

// What a manager's new branch starts from (friction F13): one opened from a repository whose
// local `HEAD` had fallen behind, or was only the init commit, began its work on the wrong base.
// `origin` is fetched first, bounded by the runner, and a failed fetch (offline, no `origin`) is
// no refusal: the last fetched refs still serve, and with none the caller keeps its old default.
// A branch that is only on `origin` (an open PR's) starts from `origin/<branch>`, so its commits
// are kept; any other from `origin/HEAD`'s target. The answer is a short ref, or null.

const short = async (git: Runner, repo: string, ref: string): Promise<string | null> => {
  try {
    const name = (
      await git(repo, ['rev-parse', '--verify', '--quiet', '--abbrev-ref', ref])
    ).trim();
    return name === '' ? null : name;
  } catch {
    return null;
  }
};

const defaultBranch = (git: Runner, repo: string): Promise<string | null> =>
  short(git, repo, 'refs/remotes/origin/HEAD');

export const fetchOrigin = async (
  git: Runner,
  repo: string,
  branch: string,
): Promise<string | null> => {
  // `--prune`: a branch origin deleted (a merged PR's) must not be found below and reused. The
  // explicit refspec keeps the prune to remote-tracking refs: a `--mirror` clone's own refspec
  // (`+refs/*:refs/*`) would prune its local branches, unpushed work among them. `--refmap=` stops
  // that refspec being applied too (git's opportunistic update), which in a mirror force-resets a
  // local branch origin also has. A failed fetch prunes nothing, so a stale `origin/<branch>` may
  // still serve: better than losing its commits.
  let fetched = true;
  try {
    await git(repo, [
      'fetch',
      '--quiet',
      '--prune',
      '--refmap=',
      'origin',
      '+refs/heads/*:refs/remotes/origin/*',
    ]);
  } catch (error) {
    fetched = false;
    console.error(`flux daemon: fetching origin in ${repo} failed: ${String(error)}`);
  }
  const remote = await short(git, repo, `refs/remotes/origin/${branch}`);
  if (remote !== null) return remote;
  const found = await defaultBranch(git, repo);
  if (found !== null) return found;
  // A clone made by `git init` and `remote add` has no `origin/HEAD` before git 2.48; ask it,
  // unless the fetch just failed, so an unreachable origin is not waited on twice.
  if (!fetched) return null;
  try {
    await git(repo, ['remote', 'set-head', 'origin', '--auto']);
  } catch {
    return null;
  }
  return defaultBranch(git, repo);
};
