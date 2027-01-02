import { RepoError } from '../src/repos/repo-error.ts';
import type { Repos } from '../src/repos/open-repos.ts';

// Of a box that has none and can get none.
export const noRepos: Repos = {
  list: () => Promise.resolve({ repos: [] }),
  check: () => Promise.reject(new RepoError('There are no repos here.')),
  worktree: () => Promise.reject(new RepoError('There are no repos here.')),
  changes: () => Promise.reject(new RepoError('There are no repos here.', 'no_repo')),
  change: () => Promise.reject(new RepoError('There are no repos here.', 'no_repo')),
  files: {
    list: () => Promise.reject(new RepoError('There are no folders here.', 'no_folder')),
    give: () => Promise.reject(new RepoError('There are no folders here.', 'no_folder')),
    read: () => Promise.reject(new RepoError('There are no folders here.', 'no_folder')),
    shared: {
      folder: '/data/files',
      list: () => Promise.reject(new RepoError('There are no folders here.', 'no_folder')),
      read: () => Promise.reject(new RepoError('There are no folders here.', 'no_folder')),
    },
  },
  leaving: () => Promise.reject(new RepoError('There are no repos here.')),
  isClean: () => Promise.reject(new RepoError('There are no repos here.')),
  standing: () => Promise.resolve([]),
  isGone: () => false,
  forget: () => Promise.resolve(),
  finish: () => Promise.resolve(),
  close: () => {},
};
