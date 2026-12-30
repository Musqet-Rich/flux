import type { Repo } from '@flux/protocol';

import { askRemote } from './ask-remote.ts';
import { eitherWay } from './either-way.ts';
import type { KnownRepos } from './known-repos.ts';
import type { Git, GitRun } from './open-git.ts';
import { startPoint } from './start-point.ts';
import { whyGitFailed } from './why-git-failed.ts';

export interface StartCheck {
  readonly repo: Repo;
  readonly branch: string | undefined;
  readonly mark: GitRun['mark'];
  // For all that a remote is asked, in milliseconds.
  readonly within: number;
}

// Whether a worktree could start there now: rejects with RepoError if not. It clones, fetches and
// writes nothing, so the answer can be another one later.
export const checkStart = async (
  git: Git,
  { known, top }: { readonly known: KnownRepos; readonly top: string },
  { repo, branch, mark = {}, within }: StartCheck,
): Promise<void> => {
  const { remote: name } = repo;
  const here = await (typeof name === 'string' ? known.here(name) : known.in(repo.folder ?? ''));
  if (here && !here.remote) {
    await startPoint(git, { repo: here, branch });
    return;
  }
  const until = Date.now() + within;
  const late = askRemote.late(within);
  const ask = (folder: string, at: string): ReturnType<Git['run']> =>
    askRemote.list(git, folder, { at, branch, mark, within: Math.max(until - Date.now(), 1) });
  if (here?.remote) {
    const asked = await ask(here.folder, here.remote.as);
    if (asked.how !== 'done') throw whyGitFailed(asked, late);
    askRemote.startIn(asked.output, branch, here.branch);
    return;
  }
  const { output } = await eitherWay({ top, name: name ?? '', late }, (address) =>
    ask(top, address),
  );
  askRemote.startIn(output, branch);
};
