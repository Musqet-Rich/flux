import type { Runner } from './git-actions.ts';

// What a manager's new branch starts from (friction F13): one opened from a repository whose
// local `HEAD` had fallen behind, or was only the init commit, began its work on the wrong base.
// `origin` is fetched first, bounded by the runner, and a failed fetch (offline, no `origin`) is
// no refusal: the last fetched refs still serve, and with none the caller keeps its old default.
// A branch that is only on `origin` (an open PR's) starts from `origin/<branch>`, so its commits
// are kept; any other from `origin/HEAD`'s target. A `--mirror` clone is not fetched: the caller
// keeps its old default. The answer is a short ref, or null.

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

// Whether the command exits 0; any failure (a missing ref, no repository) is no.
const succeeds = async (git: Runner, repo: string, args: string[]): Promise<boolean> => {
  try {
    await git(repo, args);
    return true;
  } catch {
    return false;
  }
};

// A `--mirror` clone keeps origin's branches as its own `refs/heads/*`: there are no
// remote-tracking refs to read, and writing some would be copied back by a `push --mirror`.
const isMirror = async (git: Runner, repo: string): Promise<boolean> => {
  try {
    return (await git(repo, ['config', '--bool', 'remote.origin.mirror'])).trim() === 'true';
  } catch {
    return false;
  }
};

// `--prune`: a branch origin deleted (a merged PR's) must not be found below and reused. The
// explicit refspec keeps the prune to remote-tracking refs, and `--refmap=` stops a configured
// refspec being applied too (git's opportunistic update). A failed fetch prunes nothing, so a
// stale `origin/<branch>` may still serve: better than losing its commits.
const fetch = async (git: Runner, repo: string): Promise<boolean> => {
  try {
    const refspec = '+refs/heads/*:refs/remotes/origin/*';
    await git(repo, ['fetch', '--quiet', '--prune', '--refmap=', 'origin', refspec]);
    return true;
  } catch (error) {
    console.error(`flux daemon: fetching origin in ${repo} failed: ${String(error)}`);
    return false;
  }
};

// `origin/<branch>` unless origin's default branch already holds all of it (a merged branch origin
// never deleted, or one with no commits of its own): then the default branch, which is newer and
// loses nothing.
const branchOnOrigin = async (
  git: Runner,
  repo: string,
  branch: string,
  found: string | null,
): Promise<string | null> => {
  const remote = await short(git, repo, `refs/remotes/origin/${branch}`);
  if (remote === null || found === null || remote === found) return remote;
  const merged = await succeeds(git, repo, ['merge-base', '--is-ancestor', remote, found]);
  return merged ? found : remote;
};

export const fetchOrigin = async (
  git: Runner,
  repo: string,
  branch: string,
): Promise<string | null> => {
  if (await isMirror(git, repo)) return null;
  const fetched = await fetch(git, repo);
  const found = await defaultBranch(git, repo);
  const remote = await branchOnOrigin(git, repo, branch, found);
  if (remote !== null) return remote;
  if (found !== null) return found;
  // A clone made by `git init` and `remote add` has no `origin/HEAD` before git 2.48; ask it,
  // unless the fetch just failed, so an unreachable origin is not waited on twice.
  if (!fetched) return null;
  if (!(await succeeds(git, repo, ['remote', 'set-head', 'origin', '--auto']))) return null;
  return defaultBranch(git, repo);
};
