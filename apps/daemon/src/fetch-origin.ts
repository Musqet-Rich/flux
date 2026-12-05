import type { Runner } from './git-actions.ts';

// A manager's new session starts from the remote's current default branch (friction F13): one
// opened from a repository whose local `HEAD` had fallen behind, or was only the init commit,
// began its work on the wrong base. `origin` is fetched first, bounded by the runner, and a
// failed fetch (offline, no `origin`) is no refusal: the last fetched `origin/HEAD` still serves,
// and with none the caller keeps its old default. The answer is `origin/HEAD`'s target as a short
// ref (`origin/main`), or null.
export const fetchOrigin = async (git: Runner, repo: string): Promise<string | null> => {
  try {
    await git(repo, ['fetch', '--quiet', 'origin']);
  } catch (error) {
    console.error(`flux daemon: fetching origin in ${repo} failed: ${String(error)}`);
  }
  try {
    const ref = (
      await git(repo, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])
    ).trim();
    return ref === '' ? null : ref;
  } catch {
    return null;
  }
};
