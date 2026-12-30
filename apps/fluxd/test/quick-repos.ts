import type { Repos } from '../src/repos/open-repos.ts';

// Every worktree that is asked for is there at once, in this folder.
export const quickRepos = (folder: string): Pick<Repos, 'worktree' | 'check'> => ({
  check: () => Promise.resolve(),
  worktree: ({ repo }) => Promise.resolve({ folder, repo, branch: 'flux-1', text: 'It is made.' }),
});
