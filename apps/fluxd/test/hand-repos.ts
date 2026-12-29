import { RepoError } from '../src/repos/repo-error.ts';
import type { Repos, WorktreeMade, WorktreeWanted } from '../src/repos/open-repos.ts';

export interface HandRepos {
  readonly repos: Pick<Repos, 'worktree'>;
  // All that was asked for.
  readonly asked: WorktreeWanted[];
  // The next one that waits is there, in this folder, or cannot be had.
  readonly made: (folder: string) => void;
  readonly failed: (error?: Error) => void;
}

// Makes no worktree, and waits until the test says what came of each.
export const handRepos = (): HandRepos => {
  const asked: WorktreeWanted[] = [];
  const waiting: PromiseWithResolvers<WorktreeMade>[] = [];
  return {
    asked,
    repos: {
      worktree: (wanted) => {
        asked.push(wanted);
        const one = Promise.withResolvers<WorktreeMade>();
        waiting.push(one);
        return one.promise;
      },
    },
    made: (folder) => {
      const { repo } = asked.at(-waiting.length) ?? {};
      if (!repo) throw new TypeError('nobody asked for a worktree');
      waiting.shift()?.resolve({ folder, repo, branch: 'flux-1', text: 'It is made.' });
    },
    failed: (error = new RepoError('No such repo.')) => {
      waiting.shift()?.reject(error);
    },
  };
};
