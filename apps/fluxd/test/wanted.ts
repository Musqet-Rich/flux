import type { WorktreeWanted } from '../src/repos/open-repos.ts';

// What a session asks for that works in this repo. Its worktree is `<session>-1`.
export const wanted = (
  repo: string | { box: string; folder: string },
  more: Partial<WorktreeWanted> = {},
): WorktreeWanted => ({
  session: '01234567-89ab-4cde-8f01-23456789abcd',
  term: 1,
  repo: typeof repo === 'string' ? { remote: repo, box: null, folder: null } : repo,
  branch: undefined,
  mark: {},
  ...more,
});
